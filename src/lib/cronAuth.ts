import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { AuthenticationError, InfrastructureError } from './errors';

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Aceita CRON_SECRET apenas em Authorization: Bearer (nunca na URL, para não vazar em logs de acesso)
export function requireCronAuth(req: Pick<NextRequest, 'headers'>): void {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new InfrastructureError('CRON_SECRET não configurado.');

  const header = req.headers.get('authorization');
  const presented = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (presented === '' || !timingSafeEqualStrings(presented, secret)) {
    throw new AuthenticationError('Credencial de cron ausente ou inválida.', 'AUTHENTICATION_ERROR', 'cron-secret-mismatch');
  }
}
