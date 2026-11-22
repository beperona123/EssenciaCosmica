/**
 * Abuse limits for the public and buyer APIs (`fix-api-abuse-limits`, SEC-A12). Contract:
 * `openspec/specs/api-request-limits/spec.md`.
 *
 * Body size and input bounds are fixed safety rules; the rate limits are tunable by environment
 * (the e2e web server raises them: one machine runs many checkouts from one IP and one account).
 */

export function positiveIntFromEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Largest JSON body a route wrapped in `apiHandler` reads. Multipart uploads keep their own cap. */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

/** Most lines in one order, order quote or shipping quote. */
export const MAX_ORDER_LINES = 20;
/** Most coupon codes in one order or order quote, and the longest one. */
export const MAX_COUPON_CODES = 5;
export const MAX_COUPON_CODE_LENGTH = 40;

/** Rate-limit window for the order routes, in seconds (15 minutes). */
export const ORDER_RATE_WINDOW_SECONDS = 15 * 60;

/** Per signed-in buyer (user id and IP), per window. */
export const ORDER_SUBMITS_PER_WINDOW = positiveIntFromEnv('ORDER_SUBMITS_PER_15_MIN', 10);
export const ORDER_QUOTES_PER_WINDOW = positiveIntFromEnv('ORDER_QUOTES_PER_15_MIN', 60);
export const PIX_REQUESTS_PER_WINDOW = positiveIntFromEnv('PIX_REQUESTS_PER_15_MIN', 20);
