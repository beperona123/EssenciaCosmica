import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthenticationError } from '@/lib/errors';

export interface AuthenticatedUser {
  readonly userId: string;
  readonly role: string;
}

/**
 * Reads and verifies the `accessToken` cookie on an incoming request and
 * returns the caller's identity. Throws `AuthenticationError` (HTTP 401) when
 * no token is present or it is invalid/expired/blocklisted.
 *
 * Counterpart to `requireAdmin` (`src/lib/admin-guard.ts`) for buyer-facing
 * routes that only need "is this a signed-in user", not a role check.
 */
export async function requireAuth(req: NextRequest): Promise<AuthenticatedUser> {
  const token = req.cookies.get('accessToken')?.value;
  if (!token) {
    throw new AuthenticationError('Autenticação necessária.', 'TOKEN_EXPIRED');
  }

  const payload = await verifyAccessToken(token, { audience: 'storefront' });
  if (!payload) {
    throw new AuthenticationError('Autenticação necessária.', 'TOKEN_EXPIRED');
  }

  return { userId: payload.userId, role: payload.role };
}
