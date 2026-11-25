import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { AuthenticationError, InfrastructureError } from './errors';

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Guards a `/api/cron/*` route. The secret is read only from `Authorization: Bearer <CRON_SECRET>`,
 * compared in constant time. It is never accepted in the URL: query strings end up in Cloudflare and
 * Railway access logs and in browser history (SEC-A10, `fix-env-secret-hardening`).
 *
 * @throws InfrastructureError when `CRON_SECRET` is not configured
 * @throws AuthenticationError when the header is missing or wrong
 */
export function requireCronAuth(req: Pick<NextRequest, 'headers'>): void {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new InfrastructureError('CRON_SECRET não configurado.');

  const header = req.headers.get('authorization');
  const presented = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (presented === '' || !timingSafeEqualStrings(presented, secret)) {
    throw new AuthenticationError('Credencial de cron ausente ou inválida.', 'AUTHENTICATION_ERROR', 'cron-secret-mismatch');
  }
}
