import { SignJWT, jwtVerify } from 'jose';
import { redis } from '@/lib/redis';

export type SessionRealm = 'admin' | 'storefront';

export interface JwtPayload {
  userId: string;
  role: string;
  firstName: string;
  authProvider: string;
  isProfileComplete?: boolean;
  aud?: string;
}

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-default-key-for-dev';
const encodedSecret = new TextEncoder().encode(JWT_SECRET);

export async function signAccessToken(
  payload: JwtPayload,
  realm: SessionRealm = 'storefront',
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setAudience(realm)
    .setExpirationTime('15m')
    .sign(encodedSecret);
}

export interface VerifyAccessTokenOptions {
  audience: SessionRealm;
  checkBlocklist?: boolean;
}

/**
 * Verifies an access token's signature, expiry, and audience, and (by default) that its
 * `jti` isn't on the logout blocklist. `checkBlocklist: false` skips the Redis
 * lookup, for callers that only need "is this a genuine, unexpired token"
 * (the proxy on public routes, `session-state-consistency` D1).
 */
export async function verifyAccessToken(
  token: string,
  { audience, checkBlocklist = true }: VerifyAccessTokenOptions,
): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, encodedSecret, { audience });
    if (checkBlocklist && payload.jti) {
      const isBlocked = await redis.get(`blocklist:jti:${payload.jti}`);
      if (isBlocked) {
        return null;
      }
    }
    return payload as unknown as JwtPayload;
  } catch {
    return null;
  }
}
