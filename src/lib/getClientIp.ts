import type { NextRequest } from 'next/server';

/**
 * Extracts the requesting client's IP address. Trusts `x-forwarded-for`
 * outright — there is no reverse-proxy verification layer in this codebase —
 * falling back to the loopback address when the header is absent (true for
 * Playwright's e2e server, which has no proxy in front of it; see
 * admin-ip-allowlist's design notes).
 *
 * Only while `REMOTE_PREVIEW_MODE=1` (see remote-preview-access), `cf-connecting-ip`
 * — set by Cloudflare's edge to the real visitor IP — is preferred over
 * `x-forwarded-for`, since `cloudflared` is documented as unreliable about forwarding
 * the latter (cloudflare/cloudflared#1426). Never trusted outside that explicit,
 * developer-invoked mode, so this never changes IP detection in production, tests, or
 * plain `next dev`.
 */
export function getClientIp(req: NextRequest | Pick<NextRequest, 'headers'>): string {
  if (process.env.REMOTE_PREVIEW_MODE === '1') {
    const cfConnectingIp = req.headers.get('cf-connecting-ip');
    if (cfConnectingIp) return cfConnectingIp;
  }
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}
