import { existsSync } from 'node:fs';
import path from 'node:path';
import nextConfig from './next.config';
import { NEVER_CACHE_PAGE_PATTERNS, isNeverCachePageRoute } from '@/lib/cache/never-cache-routes';
import { mediaRewrites } from './src/lib/mediaRewrites';

describe('next.config', () => {
  it('allows the trycloudflare.com wildcard as a dev origin, so dev:remote sessions are not blocked by Next.js dev-server cross-origin protection', () => {
    expect(nextConfig.allowedDevOrigins).toContain('*.trycloudflare.com');
  });

  // abacatepay-webhook-signature-verification D7: AbacatePay appends ?webhookSecret= to every
  // delivery, so no webhook request line may be logged.
  describe('incoming-request logging', () => {
    const incoming = nextConfig.logging ? nextConfig.logging.incomingRequests : undefined;
    const ignore = typeof incoming === 'object' ? (incoming.ignore ?? []) : [];
    const isIgnored = (path: string) => ignore.some((pattern) => pattern.test(path));

    it.each([
      '/api/webhooks/payment-confirmation',
      '/api/webhooks/payment-confirmation?webhookSecret=s3cret',
      '/api/webhooks/superfrete',
    ])('does not log %s', (path) => {
      expect(isIgnored(path)).toBe(true);
    });

    it.each(['/', '/api/orders/1', '/perfil/pedidos', '/api/webhooks-docs'])('still logs %s', (path) => {
      expect(isIgnored(path)).toBe(false);
    });
  });

  it('turns off dev logging of Server Action arguments (serverFunctions: false)', () => {
    const logging = typeof nextConfig.logging === 'object' ? nextConfig.logging : undefined;
    expect(logging?.serverFunctions).toBe(false);
  });

  // remove-legacy-pedido-route: `/pedido/<id>` (legacy email links) is gone; its server-component
  // redirect intermittently crashed React streaming and hung requests.
  describe('legacy /pedido route', () => {
    it('has no redirect rule for /pedido', async () => {
      const redirects = (await nextConfig.redirects?.()) ?? [];
      expect(redirects.filter((r) => r.source.startsWith('/pedido'))).toEqual([]);
    });

    it('has no /pedido page left in the customer route group', () => {
      expect(existsSync(path.join(__dirname, 'src/app/(customer)/pedido'))).toBe(false);
    });

    it('is no longer listed as a never-cache page route', () => {
      expect(NEVER_CACHE_PAGE_PATTERNS).not.toContain('/pedido/*');
      expect(isNeverCachePageRoute('/pedido/abc')).toBe(false);
    });
  });

  // product-media-cdn D3: the app has no /media route; dev reaches the local bucket via a rewrite.
  it('wires the media rewrites from the environment', async () => {
    expect(typeof nextConfig.rewrites).toBe('function');
    const rewrites = await nextConfig.rewrites!();
    expect(rewrites).toEqual(mediaRewrites(process.env));
  });

  it('has no application route under /media in any tier', () => {
    expect(existsSync(path.join(__dirname, 'src/app/media'))).toBe(false);
  });
});
