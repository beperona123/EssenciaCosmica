/**
 * The one retry policy of the test suites (openspec test-gate-retry-policy), read by
 * `playwright.config.ts` (local runs, the gate and CI alike) and by `scripts/pr-gate.ts`.
 *
 * - e2e: one retry, inside the same run (same load, same server). A test that passes only on the
 *   retry is reported as flaky: the local gate names it in the summary, CI fails on it.
 * - unit and integration: no retry. Their failures are bugs or real races to fix, never to absorb.
 */

import { ValidationError } from '../../src/lib/errors';

export type RetrySuite = 'unit' | 'integration' | 'e2e';

/** Playwright workers when `PLAYWRIGHT_WORKERS` is unset: two until the open flake changes are closed. */
export const E2E_DEFAULT_WORKERS = 2;

const RETRIES: Readonly<Record<RetrySuite, number>> = { unit: 0, integration: 0, e2e: 1 };

export function resolveRetryPolicy(suite: RetrySuite): { readonly retries: number } {
  return { retries: RETRIES[suite] };
}

export type PlaywrightRunPolicy = {
  readonly retries: number;
  readonly workers: number;
  readonly failOnFlakyTests: boolean;
};

/** Retries, workers and the flaky-test rule for a Playwright run in this environment. */
export function playwrightRunPolicy(env: Readonly<Record<string, string | undefined>>): PlaywrightRunPolicy {
  const raw = env.PLAYWRIGHT_WORKERS;
  let workers = E2E_DEFAULT_WORKERS;
  if (raw !== undefined && raw !== '') {
    workers = Number(raw);
    if (!Number.isInteger(workers) || workers < 1) {
      throw new ValidationError(`PLAYWRIGHT_WORKERS inválido: "${raw}" (esperado um inteiro >= 1).`);
    }
  }
  return { retries: resolveRetryPolicy('e2e').retries, workers, failOnFlakyTests: Boolean(env.CI) };
}
