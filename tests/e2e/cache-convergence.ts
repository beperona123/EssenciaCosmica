import { expect } from '@playwright/test';
import type { APIRequestContext, APIResponse, Page } from '@playwright/test';

/**
 * The live `next start` server re-reads Redis tag timestamps at most every 3 s
 * (`DEFAULT_THROTTLE_MS` in `src/lib/cache/cacheHandler.ts`). Fixtures write to Postgres out of
 * process and call `invalidateCatalogServerFree` / `invalidateTagsServerFree`, so a page cached
 * just before the write can still be served for up to ~3 s, and a server-rendered page does not
 * change on its own: only a new request can observe the fresh data.
 *
 * These helpers repeat the visit (or the request) until the assertion holds, which crosses that
 * window without a fixed sleep. Use them for any read of a catalog page right after a
 * direct write. They do not hide a real bug: if the data never converges the assertion still
 * fails when the total `timeout` runs out. Start the assertion with a positive marker (the
 * element that proves the fresh data rendered) before any negative check such as
 * `toHaveCount(0)`, which a stale page can satisfy.
 */

export interface ConvergenceOptions {
  /** Total time to keep trying, in ms (default 15 s: five times the 3 s throttle). */
  timeout?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const INTERVALS_MS = [500, 1000];
/** Budget of one attempt: the page is already loaded, so this only waits for rendering. */
const ATTEMPT_ASSERTION_TIMEOUT_MS = 3_000;
/** Budget of one navigation, so a stalled document cannot eat the whole convergence budget. */
const ATTEMPT_NAVIGATION_TIMEOUT_MS = 8_000;

/**
 * Visits `url` (resolving on `domcontentloaded`, so a stalled image cannot hang the visit) and
 * runs `assertion`; on failure visits again. `assertion` must pass the given `timeout` down to
 * the `expect` it calls so one attempt stays short.
 */
export async function gotoUntilConverged(
  page: Page,
  url: string,
  assertion: (opts: { timeout: number }) => Promise<void>,
  options: ConvergenceOptions = {},
): Promise<void> {
  await expect(async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: ATTEMPT_NAVIGATION_TIMEOUT_MS });
    await assertion({ timeout: ATTEMPT_ASSERTION_TIMEOUT_MS });
  }).toPass({ timeout: options.timeout ?? DEFAULT_TIMEOUT_MS, intervals: INTERVALS_MS });
}

/** Repeats `request.get(url)` until `assertion` stops throwing. */
export async function requestUntilConverged(
  request: APIRequestContext,
  url: string,
  assertion: (response: APIResponse) => Promise<void>,
  options: ConvergenceOptions = {},
): Promise<void> {
  await expect(async () => {
    await assertion(await request.get(url));
  }).toPass({ timeout: options.timeout ?? DEFAULT_TIMEOUT_MS, intervals: INTERVALS_MS });
}
