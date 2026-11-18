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

/**
 * Verifies the `X-Origin-Verify` header sent by Cloudflare against `ORIGIN_VERIFY_SECRET`.
 */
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
 * Extracts the requesting client's IP address.
 *
 * When `ORIGIN_VERIFY_SECRET` is configured (staging/production behind Cloudflare),
 * `cf-connecting-ip` is trusted only if `x-origin-verify` matches the secret;
 * otherwise all forwarding headers (`x-forwarded-for`, `cf-connecting-ip`) are
 * ignored and `'127.0.0.1'` is returned.
 *
 * When `ORIGIN_VERIFY_SECRET` is unset (dev/test), `cf-connecting-ip` is preferred
 * under `REMOTE_PREVIEW_MODE=1`, falling back to `x-forwarded-for` or `'127.0.0.1'`.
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
