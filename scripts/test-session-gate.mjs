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
 * command gets PLAYWRIGHT_WORKERS=1 (e2e's default is 3; Jest ignores it).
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
import dotenv from 'dotenv';
import pg from 'pg';
import { installSignalForwarding, reapWorktreeStartServers, waitForForeignDevOrQaLock } from './lib/devServerProbe.mjs';
import {
  HEAVY_LOCK_NAMESPACE,
  acquireHeavySlot,
  heavySlotCount,
  isHeavyCommand,
  memoryNeedBytes,
  suiteClass,
  waitForHeadroom,
} from './lib/heavySlot.mjs';

/** The devenv cgroup's limit and anonymous memory (fix-devenv-memory-freeze, design D1). */
function readCgroupMemory() {
  try {
    const maxText = readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
    const stat = readFileSync('/sys/fs/cgroup/memory.stat', 'utf8');
    let swapBytes = 0;
    try {
      swapBytes = Number(readFileSync('/sys/fs/cgroup/memory.swap.current', 'utf8').trim()) || 0;
    } catch {
      // no swap accounting
    }
    return {
      maxBytes: maxText === 'max' ? null : Number(maxText),
      anonBytes: Number(/^anon\s+(\d+)/m.exec(stat)?.[1] ?? 0),
      swapBytes,
    };
  } catch {
    return { maxBytes: null, anonBytes: 0 };
  }
}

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
    if (existsSync('/sys/fs/cgroup/memory.pressure')) {
      const raw = readFileSync('/sys/fs/cgroup/memory.pressure', 'utf8');
      memoryPressureSomeAvg10 = Number.parseFloat(raw.match(/^some\s+avg10=([\d.]+)/m)?.[1] ?? '0');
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

function databaseUrl() {
  if (existsSync('.env.test')) {
    const fromFile = dotenv.parse(readFileSync('.env.test')).DATABASE_URL;
    if (fromFile) return fromFile;
  }
  return process.env.DATABASE_URL;
}

async function connect() {
  const url = databaseUrl();
  if (!url) return null;
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString(), connectionTimeoutMillis: 5_000 });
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
  // running with its port and memory (openspec fix-gate-orphan-webserver; INCIDENTS.md 2026-11-15).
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
  if (contendedNow) {
    env.PLAYWRIGHT_WORKERS = '1';
    if (!env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS) {
      env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS = '480000';
    }
  }
  // Playwright runs: stop any `next start` this worktree still has from a killed earlier run (it
  // would hold the e2e port and 0.5-1 GB) and anything this run leaves behind. Before the memory
  // check, so an orphan of this worktree does not count against the headroom.
  const runsPlaywright = path.basename(command) === 'playwright';
  let reapedBefore = false;
  let client = process.env.CI ? null : await connect();
  if (client) {
    try {
      if (isHeavyCommand(command, args)) {
        // Heavy slot first, then a session slot: a waiting heavy run never holds a session.
        const { waitedMs } = await acquireHeavySlot({
          slots: heavySlotCount(),
          tryLock: async (slot) =>
            (await client.query('SELECT pg_try_advisory_lock($1, $2) AS ok', [HEAVY_LOCK_NAMESPACE, slot])).rows[0].ok,
        });
        if (waitedMs > 1_000) console.log(`[test-session-gate] heavy slot acquired after ${Math.round(waitedMs / 1000)}s.`);
        // Check again now that the slot is ours: `qa:dev start` claims the heavy slots until it has
        // written the QA lock, so a dev server that passed its check before we took the slot shows up
        // here (fix-devenv-memory-followups). Without this, both checks could pass in one window.
        try {
          await waitForForeignDevOrQaLock();
        } catch (err) {
          console.error(err instanceof Error ? err.message : String(err));
          await client.end().catch(() => {});
          process.exit(1);
        }
        if (runsPlaywright) {
          await reapLeftoverWebServers('antes do e2e');
          reapedBefore = true;
        }
        // Holding the slot, wait for the memory this suite class needs (design D2).
        const cls = suiteClass(command, args);
        const memory = await waitForHeadroom({
          read: readCgroupMemory,
          needBytes: memoryNeedBytes(cls),
          maxWaitMs: Number(process.env.GATE_MEMORY_WAIT_MIN ?? 20) * 60_000,
        });
        if (!memory.ok) {
          console.error(
            `[test-session-gate] not enough memory for the ${cls} suite after ${Math.round(memory.waitedMs / 60_000)} min: ${memory.reason}. ` +
              'Not starting it (that is how the container froze on 2026-11-17). Stop qa:dev or another session and retry.',
          );
          await client.end().catch(() => {});
          process.exit(NO_MEMORY_EXIT);
        }
        if (memory.waitedMs > 1_000) console.log(`[test-session-gate] memory available after ${Math.round(memory.waitedMs / 1000)}s.`);
      }
      const { contended } = await acquire(client);
      writeGateStartSnapshot();
      const others = (await heldSlots(client, DEFAULT_MAX_SESSIONS)) - 1;
      if ((others > 0 || contended) && !env.PLAYWRIGHT_WORKERS) {
        env.PLAYWRIGHT_WORKERS = '1';
      }
      if (contended) {
        if (!env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS) {
          env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS = '480000';
        }
        console.log('[test-session-gate] Modo contended ativo (1 vaga, PLAYWRIGHT_WORKERS=1, timeout 480s).');
      } else if (others > 0) {
        console.log(`[test-session-gate] ${others} outra(s) sessão(ões) testando; e2e com 1 worker.`);
      }
    } catch (err) {
      console.warn(`[test-session-gate] falha no Postgres (${err.message}); rodando sem limite de sessões.`);
      await client.end().catch(() => {});
      client = null;
    }
  }
  if (runsPlaywright && !reapedBefore) await reapLeftoverWebServers('antes do e2e');
  const code = await run(env);
  if (runsPlaywright) await reapLeftoverWebServers('depois do e2e');
  await client?.end().catch(() => {});
  process.exit(code);
}
