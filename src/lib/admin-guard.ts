import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthorizationError } from '@/lib/errors';

/**
 * Reads and verifies the accessToken cookie on an incoming request.
 * Throws AuthorizationError (HTTP 403) when:
 *  - no token is present, or
 *  - the token is invalid / expired, or
 *  - the decoded role is not ADMIN.
 */
export async function requireAdmin(req: NextRequest): Promise<void> {
  // Local development bypasses admin auth so the panel can be exercised against
  // seeded data without a login round-trip — this mirrors the same bypass in
  // `src/proxy.ts`. Kept narrow: only `next dev` (NODE_ENV === 'development').
  // `NODE_ENV === 'test'` (Jest) and the production e2e server keep the guard on,
  // so the integration tests that assert 403 still hold.
  if (process.env.NODE_ENV === 'development') {
    return;
  }

  const token = req.cookies.get('accessToken')?.value;

  if (!token) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const payload = await verifyAccessToken(token);

  if (!payload || payload.role !== 'ADMIN') {
    throw new AuthorizationError('Acesso não autorizado.');
  }
}
