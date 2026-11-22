import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { ADMIN_ACCESS_TOKEN_COOKIE } from '@/lib/auth/sessionCookie';
import { isStoreLaunched } from '@/services/config/store-config.service';
import { db } from '@/prisma/db';

/**
 * Reads and verifies the adminAccessToken cookie on an incoming request.
 * Throws AuthenticationError (HTTP 401, code `TOKEN_EXPIRED`) when no admin token is present
 * or it is invalid / expired / blocklisted / not admin audience: the admin HTTP client
 * refreshes the session once and retries (fix-admin-session-api-refresh).
 * Throws AuthorizationError (HTTP 403) when the request's IP is not in ADMIN_IP_ALLOWLIST,
 * or the decoded role or the account's stored role is not ADMIN (or the account is gone):
 * refreshing cannot fix those.
 * This check applies identically in every environment — no NODE_ENV bypass
 * ever returns a synthetic admin identity.
 */
export async function requireAdmin(req: NextRequest): Promise<{ userId: string }> {
  if (!isAllowedAdminIp(getClientIp(req))) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const token = req.cookies.get(ADMIN_ACCESS_TOKEN_COOKIE)?.value;

  if (!token) {
    throw new AuthenticationError('Sessão expirada.', 'TOKEN_EXPIRED');
  }

  const payload = await verifyAccessToken(token, { audience: 'admin' });

  if (!payload) {
    throw new AuthenticationError('Sessão expirada.', 'TOKEN_EXPIRED');
  }

  if (payload.role !== 'ADMIN') {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  if (!(await isAdminAccount(payload.userId))) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  return { userId: payload.userId };
}

/**
 * The token's role is what it was at sign-in: a demoted or deleted admin, or a
 * token signed with a leaked secret, must not pass on it alone
 * (`admin-auth-mfa` "Admin requests re-check the account's role").
 */
async function isAdminAccount(userId: string): Promise<boolean> {
  const account = await db.orm.public.User.where({ id: userId }).select('role').first();
  return account?.role === 'ADMIN';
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
      if (payload && payload.role === 'ADMIN' && (await isAdminAccount(payload.userId))) {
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
