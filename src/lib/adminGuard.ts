import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { ADMIN_ACCESS_TOKEN_COOKIE } from '@/lib/auth/sessionCookie';
import { isStoreLaunched } from '@/services/config/store-config.service';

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

/**
 * Asserts that the store is launched before allowing public access to storefront APIs.
 * If the store is not yet launched, only requests from an allowlisted admin IP or carrying
 * a valid admin session are permitted through; all other requests are rejected with
 * AuthorizationError.
 */
export async function assertStoreLaunched(req: NextRequest): Promise<void> {
  if (isAllowedAdminIp(getClientIp(req))) {
    return;
  }

  const token = req.cookies.get(ADMIN_ACCESS_TOKEN_COOKIE)?.value;
  if (token) {
    try {
      const payload = await verifyAccessToken(token, { audience: 'admin' });
      if (payload && payload.role === 'ADMIN') {
        return;
      }
    } catch {
      // not a valid admin token, proceed to check store status
    }
  }

  const launched = await isStoreLaunched();
  if (!launched) {
    throw new AuthorizationError('Loja em pré-lançamento.', 'STORE_NOT_LAUNCHED');
  }
}
