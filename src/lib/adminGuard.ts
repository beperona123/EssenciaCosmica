import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { ADMIN_ACCESS_TOKEN_COOKIE } from '@/lib/auth/sessionCookie';
import { isStoreLaunched } from '@/services/config/store-config.service';
import { db } from '@/prisma/db';

/**
 * Valida IP em `ADMIN_IP_ALLOWLIST`, cookie `adminAccessToken` e role atual no banco em qualquer ambiente.
 * Lança `AuthenticationError` (401 `TOKEN_EXPIRED`) para acionar refresh automático no cliente admin e `AuthorizationError` (403) para IP ou role inválidos.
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

// Revalida a role no banco para impedir acesso de admin rebaixado ou removido com token ainda válido
async function isAdminAccount(userId: string): Promise<boolean> {
  const account = await db.orm.public.User.where({ id: userId }).select('role').first();
  return account?.role === 'ADMIN';
}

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
      // Token admin inválido segue para a checagem de lançamento da loja
    }
  }

  const launched = await isStoreLaunched();
  if (!launched) {
    throw new AuthorizationError('Loja em pré-lançamento.', 'STORE_NOT_LAUNCHED');
  }
}
