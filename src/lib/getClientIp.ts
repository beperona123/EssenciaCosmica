import type { NextRequest } from 'next/server';

const FALLBACK_CLIENT_IP = '127.0.0.1';

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function hasValidOriginVerify(
  headers: Pick<Headers, 'get'>,
  secret: string | undefined = process.env.ORIGIN_VERIFY_SECRET,
): boolean {
  const expected = secret?.trim();
  if (!expected) return false;
  const provided = headers.get('x-origin-verify')?.trim();
  if (!provided) return false;
  return constantTimeEquals(provided, expected);
}

/**
 * Com `ORIGIN_VERIFY_SECRET` configurado (atrás do Cloudflare), só confia em `cf-connecting-ip` quando `x-origin-verify` é válido; caso contrário ignora headers de encaminhamento e cai em `127.0.0.1`.
 * Sem `ORIGIN_VERIFY_SECRET` (dev/test), prefere `cf-connecting-ip` apenas com `REMOTE_PREVIEW_MODE=1` e usa `x-forwarded-for` como fallback.
 */
export function getClientIp(req: NextRequest | Pick<NextRequest, 'headers'>): string {
  const originSecret = process.env.ORIGIN_VERIFY_SECRET?.trim();
  if (originSecret) {
    if (!hasValidOriginVerify(req.headers, originSecret)) {
      return FALLBACK_CLIENT_IP;
    }
    return req.headers.get('cf-connecting-ip')?.trim() || FALLBACK_CLIENT_IP;
  }

  if (process.env.REMOTE_PREVIEW_MODE === '1') {
    const cfConnectingIp = req.headers.get('cf-connecting-ip');
    if (cfConnectingIp) return cfConnectingIp;
  }
  return req.headers.get('x-forwarded-for') || FALLBACK_CLIENT_IP;
}
