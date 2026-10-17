import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { ADMIN_ACCESS_TOKEN_COOKIE } from '@/lib/auth/sessionCookie';

/**
 * Reads and verifies the adminAccessToken cookie on an incoming request.
 * Throws AuthorizationError (HTTP 403) when:
 *  - the request's IP is not in ADMIN_IP_ALLOWLIST, or
 *  - no admin token is present, or
 *  - the token is invalid / expired / not admin audience, or
 *  - the decoded role is not ADMIN.
 * This check applies identically in every environment — no NODE_ENV bypass
 * ever returns a synthetic admin identity.
 */
export async function requireAdmin(req: NextRequest): Promise<{ userId: string }> {
  if (!isAllowedAdminIp(getClientIp(req))) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const token = req.cookies.get(ADMIN_ACCESS_TOKEN_COOKIE)?.value;

  if (!token) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const payload = await verifyAccessToken(token, { audience: 'admin' });

  if (!payload || payload.role !== 'ADMIN') {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  return { userId: payload.userId };
}
