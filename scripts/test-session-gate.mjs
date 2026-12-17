#!/usr/bin/env node
/**
 * Caps how many sessions run test suites at once in this devcontainer
 * (`worktree-test-isolation`). Every worktree has its own test database, Redis
 * index and e2e port, but they all share the container's CPU/memory.
 *
 *   node scripts/test-session-gate.mjs <command> [...args]
 *
 * Takes one of MAX_SESSIONS Postgres advisory locks (on the `postgres` maintenance
 * database, so every worktree sees the same set), waiting while all are held, then
 * runs the command and exits with its code. The lock lives on this process's
 * connection, so it is released however the process ends.
 *
 * When another session already holds a lock and PLAYWRIGHT_WORKERS isn't set, the
 * command gets PLAYWRIGHT_WORKERS=1 (e2e's default is 2, scripts/lib/retryPolicy.ts; Jest ignores it) and a 480s webServer timeout.
 *
 * Every test suite (unit, integration, e2e) first takes the machine-wide heavy slot, then waits
 * until the devenv cgroup has the memory its class needs, and exits 75 if it never does
 * (fix-devenv-memory-freeze: one suite at a time; the container froze at its limit on 2026-11-17).
 *
 * Skipped (command runs directly) under CI, or when Postgres can't be reached —
 * the gate must never be the reason tests can't run.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { findForeignDevOrQaLock, installSignalForwarding, reapWorktreeStartServers, waitForForeignDevOrQaLock } from './lib/devServerProbe.mjs';
import { runChromiumPreflight } from './lib/chromiumPreflight.cjs';
import { readCgroupMemory } from './lib/memoryWatchdog.mjs';
import {
  HEAVY_LOCK_NAMESPACE,
  acquireHeavySlot,
  acquireHeavySlotClear,
  adminDatabaseUrl,
  heavySlotCount,
  isHeavyCommand,
  acquireSlotWithHeadroom,
  headroomVerdict,
  memoryNeedBytes,
  resolveTestSessionEnv,
  suiteClass,
  waitForHeadroom,
} from './lib/heavySlot.mjs';

/** Exit code when a suite never got the memory it needs (EX_TEMPFAIL: retry later, not a test failure). */
const NO_MEMORY_EXIT = 75;

function writeGateStartSnapshot() {
  try {
    let loadavg = '0.00 0.00 0.00';
    if (existsSync('/proc/loadavg')) {
      loadavg = readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/).slice(0, 3).join(' ');
    }
    let max = 0;
    let oom = 0;
    let oom_kill = 0;
    if (existsSync('/sys/fs/cgroup/memory.events')) {
      const raw = readFileSync('/sys/fs/cgroup/memory.events', 'utf8');
      max = Number.parseInt(raw.match(/^max\s+(\d+)/m)?.[1] ?? '0', 10);
      oom = Number.parseInt(raw.match(/^oom\s+(\d+)/m)?.[1] ?? '0', 10);
      oom_kill = Number.parseInt(raw.match(/^oom_kill\s+(\d+)/m)?.[1] ?? '0', 10);
    }
    let memoryPressureSomeAvg10 = 0;
    let memoryPressureFullTotalUs = 0;
    if (existsSync('/sys/fs/cgroup/memory.pressure')) {
      const raw = readFileSync('/sys/fs/cgroup/memory.pressure', 'utf8');
      memoryPressureSomeAvg10 = Number.parseFloat(raw.match(/^some\s+avg10=([\d.]+)/m)?.[1] ?? '0');
      // Full-stall time so far: triage compares it with its own reading to see the run's stall.
      memoryPressureFullTotalUs = Number.parseInt(raw.match(/^full\s.*?total=(\d+)/m)?.[1] ?? '0', 10);
    }
    let cpuNrThrottled = 0;
    if (existsSync('/sys/fs/cgroup/cpu.stat')) {
      const raw = readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8');
      cpuNrThrottled = Number.parseInt(raw.match(/^nr_throttled\s+(\d+)/m)?.[1] ?? '0', 10);
    }
    const snap = {
      capturedAt: new Date().toISOString(),
      loadavg,
      memoryEvents: { max, oom, oom_kill },
      memoryPressureSomeAvg10,
      memoryPressureFullTotalUs,
      cpuNrThrottled,
      memoryCurrentBytes: 0,
      memoryMaxBytes: 0,
    };
    const dir = path.join(os.homedir(), '.orq', 'gate-start-snapshots');
    mkdirSync(dir, { recursive: true });
    const wtKey = path.basename(process.cwd()).replace(/[^a-zA-Z0-9_-]/g, '_');
    writeFileSync(path.join(dir, `${wtKey}.json`), JSON.stringify(snap, null, 2), 'utf8');
  } catch {
    // non-fatal
  }
}

const DEFAULT_MAX_SESSIONS = 3;
/** First key of the two-key advisory lock; the second is the slot index. */
const LOCK_NAMESPACE = 7_340_002;
const POLL_MS = 5_000;
const WAIT_LOG_EVERY_MS = 30_000;

export function readContendedModeFromLedger(ledgerPath = process.env.ORQ_LEDGER_PATH || path.join(os.homedir(), '.orq', 'ledger.json'), now = new Date()) {
  try {
    if (!existsSync(ledgerPath)) return false;
    const raw = readFileSync(ledgerPath, 'utf8');
    const parsed = JSON.parse(raw);
    const cm = parsed?.contendedMode;
    if (!cm || !cm.until) return false;
    return new Date(cm.until).getTime() > now.getTime();
  } catch {
    // Concurrent write or corrupt read is non-fatal; default to normal mode
    return false;
  }
}

const [command, ...args] = process.argv.slice(2);
const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]).endsWith('test-session-gate.mjs');
if (isDirectExecution && !command) {
  console.error('[test-session-gate] usage: node scripts/test-session-gate.mjs <command> [...args]');
  process.exit(2);
}

async function connect() {
  const adminUrl = adminDatabaseUrl();
  if (!adminUrl) return null;
  const client = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 5_000 });
  // A dropped connection mid-run only frees the slot early; never take the test run down with it.
  client.on('error', (err) => console.warn(`[test-session-gate] conexão perdida (${err.message}); vaga liberada.`));
  try {
    await client.connect();
    return client;
  } catch (err) {
    console.warn(`[test-session-gate] Postgres indisponível (${err.message}); rodando sem limite de sessões.`);
    return null;
  }
}

async function tryAcquire(client, maxSessions) {
  for (let slot = 0; slot < maxSessions; slot++) {
    const { rows } = await client.query('SELECT pg_try_advisory_lock($1, $2) AS ok', [LOCK_NAMESPACE, slot]);
    if (rows[0].ok) return slot;
  }
  return null;
}

async function heldSlots(client, maxSessions) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM pg_locks
      WHERE locktype = 'advisory' AND granted AND classid = $1 AND objid < $2`,
    [LOCK_NAMESPACE, maxSessions],
  );
  return rows[0].n;
}

async function acquire(client) {
  const startedAt = Date.now();
  let lastLog = 0;
  for (;;) {
    const contended = readContendedModeFromLedger();
    const maxSessions = contended ? 1 : DEFAULT_MAX_SESSIONS;
    const slot = await tryAcquire(client, maxSessions);
    if (slot !== null) return { slot, contended, maxSessions };
    if (Date.now() - lastLog >= WAIT_LOG_EVERY_MS) {
      const waited = Math.round((Date.now() - startedAt) / 1000);
      console.log(`[test-session-gate] ${maxSessions} sessão(ões) já estão testando${contended ? ' (modo contended)' : ''}; aguardando a vez (${waited}s)…`);
      lastLog = Date.now();
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

function run(env) {
  // The wrapped command gets its own process group, and any stop request reaches it once, as
  // SIGINT: Playwright tears its `webServer` down only on SIGINT. A SIGTERM (pr-gate's
  // `process.kill(-pid)`, a killed agent session) killed it on the spot and left `next start`
  // running with its port and memory (openspec fix-gate-orphan-webserver; docs/setup.md 2026-11-15).
  const detached = process.platform !== 'win32';
  const child = spawn(command, args, { stdio: 'inherit', env, shell: false, detached });
  installSignalForwarding(process, child, { detached });
  return new Promise((resolve) => {
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    child.on('error', (err) => {
      console.error(`[test-session-gate] falha ao iniciar ${command}: ${err.message}`);
      resolve(1);
    });
  });
}

async function reapLeftoverWebServers(when) {
  try {
    const reaped = await reapWorktreeStartServers(process.cwd());
    for (const s of reaped) {
      console.log(`[test-session-gate] ${when}: parado webServer órfão deste worktree (PID ${s.pid}, grupo ${s.pgid}, porta ${s.port}).`);
    }
  } catch (err) {
    console.warn(`[test-session-gate] limpeza de webServer órfão falhou: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (isDirectExecution) {
  const env = { ...process.env };
  if (!process.env.CI) {
    try {
      await waitForForeignDevOrQaLock();
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  }
  const contendedNow = !process.env.CI && readContendedModeFromLedger();
  // Caller overrides win here too (fix-webserver-timeout-under-contention).
  if (contendedNow) Object.assign(env, resolveTestSessionEnv(env, { others: 0, contended: true }));
  // Playwright runs: stop any `next start` this worktree still has from a killed earlier run (it
  // would hold the e2e port and 0.5-1 GB) and anything this run leaves behind. Before the memory
  // check, so an orphan of this worktree does not count against the headroom.
  const runsPlaywright = path.basename(command) === 'playwright';
  let reapedBefore = false;
  let client = process.env.CI ? null : await connect();
  if (client) {
    try {
      if (isHeavyCommand(command, args)) {
        // Heavy slot first, then a session slot: a waiting heavy run never holds a session. Holding
        // the slot, look again for a dev server or QA lock: `qa:dev start` claims the slots until its
        // QA lock is written, so one that passed its check before we took the slot shows up here; if
        // so, give the slot back and wait without it (fix-devenv-memory-followups).
        // Memory first, without the slot; then the slot, then memory again (fix-test-gate-slot-deadlock:
        // an e2e that held the slot while waiting 20 min for memory blocked the very runs that would free it).
        const heavyStartedAt = Date.now();
        const cls = suiteClass(command, args);
        const needBytes = memoryNeedBytes(cls);
        let admitted;
        try {
          admitted = await acquireSlotWithHeadroom({
            waitHeadroom: () =>
              waitForHeadroom({
                read: () => readCgroupMemory(),
                needBytes,
                maxWaitMs: Number(process.env.GATE_MEMORY_WAIT_MIN ?? 20) * 60_000,
              }),
            acquire: () =>
              acquireHeavySlotClear({
                acquire: async () =>
                  (
                    await acquireHeavySlot({
                      slots: heavySlotCount(),
                      tryLock: async (slot) =>
                        (await client.query('SELECT pg_try_advisory_lock($1, $2) AS ok', [HEAVY_LOCK_NAMESPACE, slot])).rows[0].ok,
                    })
                  ).slot,
                release: async (slot) => {
                  await client.query('SELECT pg_advisory_unlock($1, $2)', [HEAVY_LOCK_NAMESPACE, slot]);
                },
                blocked: async () => findForeignDevOrQaLock() !== null,
                waitClear: () => waitForForeignDevOrQaLock(),
              }),
            release: async (slot) => {
              await client.query('SELECT pg_advisory_unlock($1, $2)', [HEAVY_LOCK_NAMESPACE, slot]);
            },
            headroomOk: () => headroomVerdict(readCgroupMemory(), needBytes).ok,
          });
        } catch (err) {
          if (!(err instanceof Error && err.message.startsWith('[test-session-gate] Recusado'))) throw err;
          console.error(err.message);
          await client.end().catch(() => {});
          process.exit(1);
        }
        if (!admitted.ok) {
          console.error(
            `[test-session-gate] not enough memory for the ${cls} suite after ${Math.round(admitted.waitedMs / 60_000)} min: ${admitted.reason}. ` +
              'Not starting it (that is how the container froze on 2026-11-17). Stop qa:dev or another session and retry.',
          );
          await client.end().catch(() => {});
          process.exit(NO_MEMORY_EXIT);
        }
        const waitedMs = Date.now() - heavyStartedAt;
        if (waitedMs > 1_000) console.log(`[test-session-gate] heavy slot and memory acquired after ${Math.round(waitedMs / 1000)}s.`);
        if (runsPlaywright) {
          await reapLeftoverWebServers('antes do e2e');
          reapedBefore = true;
        }
      }
      const { contended } = await acquire(client);
      writeGateStartSnapshot();
      const others = (await heldSlots(client, DEFAULT_MAX_SESSIONS)) - 1;
      Object.assign(env, resolveTestSessionEnv(env, { others, contended }));
      const timeoutS = Math.round(Number(env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS) / 1000);
      if (contended) {
        console.log(`[test-session-gate] Modo contended ativo (1 vaga, PLAYWRIGHT_WORKERS=${env.PLAYWRIGHT_WORKERS}, timeout ${timeoutS}s).`);
      } else if (others > 0) {
        console.log(`[test-session-gate] ${others} outra(s) sessão(ões) testando; e2e com ${env.PLAYWRIGHT_WORKERS} worker(s), timeout ${timeoutS}s.`);
      }
    } catch (err) {
      console.warn(`[test-session-gate] falha no Postgres (${err.message}); rodando sem limite de sessões.`);
      await client.end().catch(() => {});
      client = null;
    }
  }
  if (runsPlaywright && !reapedBefore) await reapLeftoverWebServers('antes do e2e');
  // Local Playwright runs: check headless Chromium still fires frames, inside the slots so another
  // worktree's build does not starve the launch (e2e-chromium-health-preflight; docs/setup.md 2026-11-13).
  if (runsPlaywright && !process.env.CI && process.env.SKIP_CHROMIUM_PREFLIGHT !== '1') {
    const preflight = await runChromiumPreflight();
    if (!preflight.ok) {
      console.error(preflight.message);
      await client?.end().catch(() => {});
      process.exit(1);
    }
  }
  const code = await run(env);
  if (runsPlaywright) await reapLeftoverWebServers('depois do e2e');
  await client?.end().catch(() => {});
  process.exit(code);
}
