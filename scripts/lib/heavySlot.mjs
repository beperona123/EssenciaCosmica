/**
 * Heavy-step slot for `scripts/test-session-gate.mjs` (openspec orchestrator-gate-concurrency-guard,
 * fix-devenv-memory-freeze). Every test suite (unit, integration, e2e) takes one machine-wide heavy
 * slot (`GATE_HEAVY_SLOTS`, default 2 since test-gate-fast-pr-tier), a second advisory-lock key space in
 * the same Postgres, and then waits until the devenv cgroup has the memory its class needs: that
 * headroom check, not the slot count, is what keeps two e2e runs from sharing the cgroup. Lint and typecheck are not
 * suites and are not gated. `qa:dev start` try-locks the heavy slots until it has written the QA lock.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

/**
 * The `postgres` admin database next to the worktree's test database (`.env.test`, else
 * `env.DATABASE_URL`), where the advisory locks live. Null without any URL. Shared by the gate and
 * `qa:dev` (fix-devenv-memory-followups).
 */
export function adminDatabaseUrl({ cwd = process.cwd(), env = process.env } = {}) {
  const envTest = path.join(cwd, '.env.test');
  const url = (existsSync(envTest) ? dotenv.parse(readFileSync(envTest)).DATABASE_URL : undefined) || env.DATABASE_URL;
  if (!url) return null;
  const admin = new URL(url);
  admin.pathname = '/postgres';
  return admin.toString();
}

/** First key of the heavy two-key advisory lock (the session gate uses 7_340_002). */
export const HEAVY_LOCK_NAMESPACE = 7_340_003;

/** `unit`, `integration` or `e2e` for a wrapped test command; null for anything else. */
export function suiteClass(command, args) {
  const base = String(command).split('/').pop();
  if (base === 'playwright') return 'e2e';
  const all = [base, ...args.map(String)];
  // The gate's home performance budget: a production build plus Chromium, sized like e2e.
  if (all.some((arg) => arg.endsWith('perf/home-budget.ts'))) return 'e2e';
  if (!all.some((arg) => arg === 'jest' || arg.endsWith('/jest') || arg.endsWith('/.bin/jest'))) return null;
  return all.some((arg) => arg.includes('jest.integration.config')) ? 'integration' : 'unit';
}

/**
 * True for every test suite. Unit counts too since fix-devenv-memory-freeze: one unit run took
 * 2.5 GB in band, and three could overlap; now one suite runs at a time in the container.
 */
export function isHeavyCommand(command, args) {
  const cls = suiteClass(command, args);
  if (cls === null) return false;
  if (cls !== 'unit') return true;
  // A targeted unit run (a few explicit spec files, no graph lookup) uses little memory: it must not
  // queue behind an e2e for the machine-wide slot (fix-test-gate-slot-deadlock: one wrangler spec
  // waited 10 min). The whole unit suite and impact-selected subsets stay heavy.
  const list = args.map(String);
  if (list.includes('--findRelatedTests')) return true;
  const specs = list.filter((arg) => /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(arg));
  return specs.length === 0 || specs.length > LIGHT_UNIT_MAX_FILES;
}

/** Explicit spec files a unit run may name and still be light (fix-test-gate-slot-deadlock). */
export const LIGHT_UNIT_MAX_FILES = 5;

const GIB = 1024 ** 3;
/**
 * Measured in openspec fix-devenv-memory-freeze design.md ("Measurements"); integration re-measured
 * with two workers in test-integration-parallel-isolation (peak +1.86 GiB of cgroup anon).
 */
const DEFAULT_NEED_GIB = { unit: 1.1, integration: 2, e2e: 3.1 };
export const SAFETY_BYTES = 0.5 * GIB;
/** PSI full avg10 at or above which swapped-out anon counts in full. */
export const SWAP_PRESSURE_PSI = 1;
/** Idle swap (no pressure) not counted against the headroom. */
export const IDLE_SWAP_ALLOWANCE_BYTES = 1 * GIB;

/** Anonymous memory a suite class needs free in the devenv cgroup (`GATE_MEMORY_NEED_<CLASS>_GIB` overrides). */
export function memoryNeedBytes(cls, env = process.env) {
  const parsed = Number.parseFloat(env[`GATE_MEMORY_NEED_${cls.toUpperCase()}_GIB`] ?? '');
  return (Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_NEED_GIB[cls]) * GIB;
}

const fmt = (bytes) => (bytes / GIB).toFixed(2);

/**
 * `max - anon - swap - safety >= need`; an unlimited cgroup always admits. Swapped-out anon still
 * counts: it comes back into RAM while the suite runs, and swap capacity is the anti-freeze buffer,
 * not room for a suite (fix-devenv-memory-followups).
 */
export function headroomVerdict({ maxBytes, anonBytes, swapBytes = 0, psiFull10 = 0 }, needBytes) {
  if (maxBytes === null || !Number.isFinite(maxBytes)) return { ok: true, reason: 'no cgroup memory limit' };
  // Idle swap (pages nobody touches, e.g. VS Code's after a past spike) is not pressure: without PSI,
  // up to IDLE_SWAP_ALLOWANCE of it is not counted (fix-test-gate-slot-deadlock). Under pressure it all counts.
  const counted = psiFull10 >= SWAP_PRESSURE_PSI ? swapBytes : Math.max(0, swapBytes - IDLE_SWAP_ALLOWANCE_BYTES);
  const free = maxBytes - anonBytes - counted - SAFETY_BYTES;
  const reason = `${fmt(free)} GiB free for tests (max ${fmt(maxBytes)}, anon ${fmt(anonBytes)}, swap ${fmt(swapBytes)}${counted < swapBytes ? ` idle, ${fmt(counted)} counted` : ''}), needs ${fmt(needBytes)} GiB (after ${fmt(SAFETY_BYTES)} GiB safety)`;
  return { ok: free >= needBytes, reason };
}

/**
 * Polls `read()` until the cgroup has room for `needBytes`, logging every 30 s. Gives up after
 * `maxWaitMs` with the reason: starting a suite without room is what froze the container.
 */
export async function waitForHeadroom({
  read,
  needBytes,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  log = (message) => console.log(message),
  pollMs = 5_000,
  maxWaitMs = 20 * 60_000,
}) {
  const startedAt = now();
  let lastLog = -Infinity;
  for (;;) {
    const verdict = headroomVerdict(read(), needBytes);
    if (verdict.ok) return { ok: true, waitedMs: now() - startedAt };
    if (now() - startedAt >= maxWaitMs) return { ok: false, waitedMs: now() - startedAt, reason: verdict.reason };
    if (now() - lastLog >= 30_000) {
      log(`[test-session-gate] waiting for memory: ${verdict.reason}; stop a dev server or another session to free it.`);
      lastLog = now();
    }
    await sleep(pollMs);
  }
}

/** Heavy slots `qa:dev start` try-locks; `GATE_HEAVY_SLOTS` is capped to it so no suite hides above. */
export const MAX_HEAVY_SLOTS = 16;

/** Heavy slots when `GATE_HEAVY_SLOTS` is unset (test-gate-fast-pr-tier; 3 is a measured follow-up). */
export const DEFAULT_HEAVY_SLOTS = 2;

export function heavySlotCount(env = process.env) {
  const parsed = Number.parseInt(env.GATE_HEAVY_SLOTS ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_HEAVY_SLOTS) : DEFAULT_HEAVY_SLOTS;
}

/**
 * Takes a heavy slot, then checks for a dev server or QA lock that started meanwhile
 * (`qa:dev start` claims the slots until its QA lock is written). If one is there, gives the slot
 * back before waiting, so an idle wait never holds the machine-wide slot (fix-devenv-memory-followups).
 */
export async function acquireHeavySlotClear({ acquire, release, blocked, waitClear }) {
  for (;;) {
    const slot = await acquire();
    if (!(await blocked())) return slot;
    await release(slot);
    await waitClear();
  }
}

/**
 * Waits for a free heavy slot. `tryLock(slot)` resolves true when the slot was taken.
 * Returns `{ slot, waitedMs }`; logs while waiting.
 */
export async function acquireHeavySlot({
  tryLock,
  slots,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  log = (message) => console.log(message),
  pollMs = 5_000,
}) {
  const startedAt = now();
  let lastLog = startedAt;
  for (;;) {
    for (let slot = 0; slot < slots; slot++) {
      if (await tryLock(slot)) return { slot, waitedMs: now() - startedAt };
    }
    if (now() - lastLog >= 30_000) {
      log(`[test-session-gate] heavy slot (integration/e2e) busy; waiting (${Math.round((now() - startedAt) / 1000)}s)…`);
      lastLog = now();
    }
    await sleep(pollMs);
  }
}

/**
 * Waits for memory WITHOUT the heavy slot, then takes the slot and checks again; if the memory went
 * to someone else meanwhile, gives the slot back and waits again (fix-test-gate-slot-deadlock: an e2e
 * held the slot 20 min waiting for memory that only the queued runs behind it could free).
 */
export async function acquireSlotWithHeadroom({ waitHeadroom, acquire, release, headroomOk }) {
  for (;;) {
    const memory = await waitHeadroom();
    if (!memory.ok) return memory;
    const slot = await acquire();
    if (headroomOk()) return { ok: true, slot };
    await release(slot);
  }
}

/** The e2e webServer timeout under contention: `next build` + `next start` exceeded 180s (2026-11-12/13). */
export const CONTENDED_WEBSERVER_TIMEOUT_MS = '480000';

/**
 * The env a gated test session runs with (fix-webserver-timeout-under-contention). When other
 * sessions hold slots or contended mode is on, Playwright gets 1 worker and a 480s webServer
 * timeout; an explicit caller value always wins. Returns a new object.
 */
export function resolveTestSessionEnv(baseEnv, { others, contended }) {
  const env = { ...baseEnv };
  if (others > 0 || contended) {
    if (!env.PLAYWRIGHT_WORKERS) env.PLAYWRIGHT_WORKERS = '1';
    if (!env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS) env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS = CONTENDED_WEBSERVER_TIMEOUT_MS;
  }
  return env;
}
