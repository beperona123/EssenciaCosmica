/**
 * Single source of truth for session lifetimes (`fix-auth-session-expiration-sync`).
 *
 * - Access token JWT + cookie: 15 minutes.
 * - Refresh session (`Session.expiresAt` in Postgres) + refresh/hint cookies:
 *   fixed 7-day absolute cap from login (non-sliding).
 */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_SESSION_TTL_DAYS = 7;
export const REFRESH_SESSION_TTL_SECONDS = REFRESH_SESSION_TTL_DAYS * 24 * 60 * 60;
export const REFRESH_SESSION_TTL_MS = REFRESH_SESSION_TTL_SECONDS * 1000;

/** Computes the fixed absolute `expiresAt` timestamp for a newly created `Session`. */
export function computeSessionExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + REFRESH_SESSION_TTL_MS);
}

/**
 * Computes the remaining whole-second lifetime (`Max-Age`) for a session's refresh
 * and hint cookies so the browser never advertises a lifetime longer than Postgres's
 * absolute `Session.expiresAt`. Clamped to `0` if already expired.
 */
export function remainingSessionMaxAgeSeconds(
  expiresAt: Date | string,
  now: Date = new Date(),
): number {
  const targetMs = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(targetMs)) return 0;
  const diffSeconds = Math.floor((targetMs - now.getTime()) / 1000);
  return Math.max(0, diffSeconds);
}
