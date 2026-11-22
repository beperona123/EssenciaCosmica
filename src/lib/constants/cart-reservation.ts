/**
 * Cart stock-reservation constants: the hold TTL and the Redis key namespace.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 *
 * ## `resv:*` Redis key namespace
 *
 * | Key                              | Type   | Value                              | TTL          |
 * | -------------------------------- | ------ | --------------------------------- | ------------ |
 * | `resv:hold:{batchId}:{cartToken}`| string | `<qty>`                            | `EX = TTL`   |
 * | `resv:batch:{batchId}`           | hash   | field `cartToken` -> `<qty>:<expiresAtEpoch>:<userId>` | none (swept lazily) |
 * | `resv:cart:{cartToken}`          | set    | member per held `batchId`         | `EX = TTL`   |
 *
 * The per-hold string key is the authoritative "is this hold still alive"
 * marker — it expires on its own with zero operational upkeep. The batch hash
 * is an enumerable index so availability reads never `SCAN` the keyspace; its
 * fields are best-effort and are `HDEL`-swept whenever their shadow key is
 * found gone. The per-cart set keeps "refresh every hold" and `GET` O(holds).
 */

/** Hold lifetime in seconds. Overridable without a code change; default 1800 (30 min). */
export const CART_RESERVATION_TTL_SECONDS = (() => {
  const raw = process.env.CART_RESERVATION_TTL_SECONDS;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1800;
})();

/** Name of the httpOnly cookie carrying the opaque cart reservation identity. */
export const CART_TOKEN_COOKIE = 'cartToken';

/** Cookie lifetime for `cartToken` — long-lived and independent of auth. */
export const CART_TOKEN_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export const resvHoldKey = (batchId: string, cartToken: string) =>
  `resv:hold:${batchId}:${cartToken}`;

export const resvBatchKey = (batchId: string) => `resv:batch:${batchId}`;

export const resvCartKey = (cartToken: string) => `resv:cart:${cartToken}`;

/**
 * Most units of one product a cart may hold and an order may carry, summed across the product's batches
 * (owner decision 17, SEC-A2 `fix-cart-reservation-hoarding`). Business rule, not tunable by env.
 */
export const MAX_UNITS_PER_PRODUCT = 5;

function positiveIntFromEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Reservation rate limits per client IP (`PUT /api/cart/reservations` needs no session, so IP is the only
 * handle). Generous on purpose: mobile carriers put many buyers behind one address. The environment can
 * raise them (the e2e web server does: one machine creates hundreds of carts); production uses the defaults.
 */
/** Requests without a `cartToken` cookie (each mints a cart) per IP per hour. */
export const RESERVATION_NEW_CARTS_PER_HOUR = positiveIntFromEnv('CART_RESERVATION_NEW_CARTS_PER_HOUR', 30);
/** Reservation writes (any `PUT`) per IP per 15 minutes. */
export const RESERVATION_WRITES_PER_15_MIN = positiveIntFromEnv('CART_RESERVATION_WRITES_PER_15_MIN', 120);
