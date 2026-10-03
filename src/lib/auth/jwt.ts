import { SignJWT, jwtVerify } from 'jose';
import { redis } from '@/lib/redis';

export interface JwtPayload {
  userId: string;
  role: string;
  firstName: string;
  authProvider: string;
  isProfileComplete?: boolean;
}

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-default-key-for-dev';
const encodedSecret = new TextEncoder().encode(JWT_SECRET);

export async function signAccessToken(payload: JwtPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(encodedSecret);
}

/**
 * Verifies an access token's signature and expiry, and (by default) that its
 * `jti` isn't on the logout blocklist. `checkBlocklist: false` skips the Redis
 * lookup, for callers that only need "is this a genuine, unexpired token"
 * (the proxy on public routes, `session-state-consistency` D1).
 */
export async function verifyAccessToken(
  token: string,
  { checkBlocklist = true }: { checkBlocklist?: boolean } = {},
): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, encodedSecret);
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
