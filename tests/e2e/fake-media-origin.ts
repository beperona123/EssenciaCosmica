import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/**
 * A fake R2-like media origin for the e2e server (openspec test-gate-image-delivery-smoke).
 * The app rewrites `/media/<sha256>.<ext>` to `${MEDIA_ORIGIN_URL}/media/...` (src/proxy.ts,
 * src/lib/mediaRewrites.ts); in production that origin is the R2 custom domain behind Cloudflare.
 * It models the one behavior that bit us: a request that still carries Cloudflare ingress headers
 * (`cf-connecting-ip`, `cf-ray`, ...) is refused with 403, as Cloudflare refuses a worker-to-custom-domain
 * subrequest (fix-media-rewrite-header-sanitization). Everything else is served with real bytes.
 *
 * `x-forwarded-*` is not refused: Next's own rewrite proxy always adds those.
 */
const FIXTURE_FILE = path.join(process.cwd(), 'public/images/tile_bottom.webp');

export const FAKE_MEDIA_BYTES = fs.readFileSync(FIXTURE_FILE);
/** The content address the seeded product photo is served under: `/media/<sha>.webp`. */
export const FAKE_MEDIA_SHA = crypto.createHash('sha256').update(FAKE_MEDIA_BYTES).digest('hex');
export const FAKE_MEDIA_PATH = `/media/${FAKE_MEDIA_SHA}.webp`;
/** A well-formed content address the origin does not hold (answers 404). */
export const MISSING_MEDIA_PATH = `/media/${'0'.repeat(64)}.webp`;

export function createFakeMediaOrigin(): http.Server {
  return http.createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname === '/__health') {
      res.writeHead(200).end('ok');
      return;
    }
    if (Object.keys(req.headers).some((name) => name.startsWith('cf-'))) {
      res.writeHead(403, { 'content-type': 'text/plain' }).end('Forbidden');
      return;
    }
    if (pathname !== FAKE_MEDIA_PATH || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not Found');
      return;
    }
    res.writeHead(200, {
      'content-type': 'image/webp',
      'content-length': FAKE_MEDIA_BYTES.length,
      'cache-control': 'public, max-age=31536000, immutable',
    });
    res.end(req.method === 'HEAD' ? undefined : FAKE_MEDIA_BYTES);
  });
}
