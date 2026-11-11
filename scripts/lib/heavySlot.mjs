/**
 * Heavy-step slot for `scripts/test-session-gate.mjs` (openspec orchestrator-gate-concurrency-guard).
 * Integration and e2e load the database and browsers; lint, typecheck and unit overlap freely
 * (3 sessions). Integration/e2e additionally take one machine-wide heavy slot
 * (`GATE_HEAVY_SLOTS`, default 1), a second advisory-lock key space in the same Postgres.
 */

/** First key of the heavy two-key advisory lock (the session gate uses 7_340_002). */
export const HEAVY_LOCK_NAMESPACE = 7_340_003;

/** True for a Jest integration run or a Playwright (e2e) run. */
export function isHeavyCommand(command, args) {
  const base = String(command).split('/').pop();
  if (base === 'playwright') return true;
  return args.some((arg) => String(arg).includes('jest.integration.config'));
}

export function heavySlotCount(env = process.env) {
  const parsed = Number.parseInt(env.GATE_HEAVY_SLOTS ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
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
