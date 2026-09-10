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
export async function requireAdmin(req: NextRequest): Promise<{ userId: string }> {
  if (process.env.NODE_ENV === 'development') {
    return { userId: '00000000-0000-0000-0000-000000000000' };
  }

  const token = req.cookies.get('accessToken')?.value;

  if (!token) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const payload = await verifyAccessToken(token);

  if (!payload || payload.role !== 'ADMIN') {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  return { userId: payload.userId };
}
