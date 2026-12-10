import { SignJWT, jwtVerify } from 'jose';
import { redis } from '@/lib/redis';
import { logError } from '@/lib/log';
import { InfrastructureError } from '@/lib/errors';
import { ACCESS_TOKEN_TTL_SECONDS } from '@/lib/auth/sessionConfig';

export type SessionRealm = 'admin' | 'storefront';

export interface JwtPayload {
  userId: string;
  role: string;
  firstName: string;
  authProvider: string;
  isProfileComplete?: boolean;
  aud?: string;
}

const MIN_JWT_SECRET_LENGTH = 32;

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new InfrastructureError(
      `JWT_SECRET must be set and at least ${MIN_JWT_SECRET_LENGTH} characters long`,
    );
  }
  return new TextEncoder().encode(secret);
}

// Access token TTL comes from `@/lib/auth/sessionConfig`; a revocation only has to outlive it.

/**
 * Redis key holding the instant (epoch seconds, fractional) before which every
 * access token of the account is refused (`auth` "Credential changes end the
 * account's other sessions").
 */
function revokedBeforeKey(userId: string): string {
  return `auth:revoked_before:${userId}`;
}

/**
 * Epoch seconds (fractional, so a token minted right after a revocation doesn't
 * share its second) from Redis's clock. Tokens are signed and revoked on
 * different replicas; one clock keeps a few milliseconds of skew between them
 * from ordering a token minted before a revocation after it.
 */
async function nowInSeconds(): Promise<number> {
  const [seconds, microseconds] = await redis.time();
  return Number(seconds) + Number(microseconds) / 1_000_000;
}

export async function signAccessToken(
  payload: JwtPayload,
  realm: SessionRealm = 'storefront',
): Promise<string> {
  const encodedSecret = getJwtSecret();
  // `exp` from the same instant as `iat`: the revoked-before bar's TTL then
  // outlives every token it refuses, whatever the signing replica's clock says.
  const issuedAt = await nowInSeconds();
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(crypto.randomUUID())
    .setIssuedAt(issuedAt)
    .setAudience(realm)
    // iat keeps the sub-second Redis time for the revoked-before bar; exp is a
    // whole second because logout blocks the jti with `EX exp - now`.
    .setExpirationTime(Math.floor(issuedAt) + ACCESS_TOKEN_TTL_SECONDS)
    .sign(encodedSecret);
}

export interface VerifyAccessTokenOptions {
  audience: SessionRealm;
  checkBlocklist?: boolean;
}

/**
 * Refuses every access token of `userId` issued until now (a credential change).
 * A token minted afterwards, such as the fresh one for the device that made the
 * change, is accepted.
 *
 * Runs after the change has committed, so a Redis failure is logged, never
 * thrown: reporting a done change as failed would have the buyer retry it, and
 * skip what follows it (the notice to the previous e-mail, spending a reset
 * token). The other sessions are already deleted; their access tokens then
 * lapse within their 15 minutes instead of at once.
 */
export async function revokeAccessTokensIssuedBefore(userId: string): Promise<void> {
  try {
    // Plain SET: two near-simultaneous changes can at worst keep the earlier of
    // two instants, both of them after every token the changes meant to evict.
    await redis.set(revokedBeforeKey(userId), String(await nowInSeconds()), 'EX', ACCESS_TOKEN_TTL_SECONDS + 60);
  } catch (error) {
    logError('jwt', `access tokens of user ${userId} not revoked after a credential change`, error);
  }
}

function issuedBeforeRevocation(issuedAt: unknown, revokedBefore: string | null): boolean {
  if (revokedBefore === null) return false;
  const bar = Number(revokedBefore);
  if (!Number.isFinite(bar)) return false;
  // A token without `iat` can't show it is newer than the revocation.
  return typeof issuedAt !== 'number' || issuedAt < bar;
}

/**
 * Verifies an access token's signature, expiry, and audience, and (by default) that its
 * `jti` isn't on the logout blocklist and that it wasn't issued before its account's
 * last credential change. `checkBlocklist: false` skips both Redis lookups, for callers
 * that only need "is this a genuine, unexpired token"
 * (the proxy on public routes, `session-state-consistency` D1).
 */
export async function verifyAccessToken(
  token: string,
  { audience, checkBlocklist = true }: VerifyAccessTokenOptions,
): Promise<JwtPayload | null> {
  const encodedSecret = getJwtSecret();
  try {
    const { payload } = await jwtVerify(token, encodedSecret, { audience });
    if (checkBlocklist) {
      const userId = typeof payload.userId === 'string' ? payload.userId : null;
      const [isBlocked, revokedBefore] = await Promise.all([
        payload.jti ? redis.get(`blocklist:jti:${payload.jti}`) : null,
        userId ? redis.get(revokedBeforeKey(userId)) : null,
      ]);
      if (isBlocked || issuedBeforeRevocation(payload.iat, revokedBefore)) {
        return null;
      }
    }
    return payload as unknown as JwtPayload;
  } catch {
    return null;
  }
}
