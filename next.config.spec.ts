import { existsSync } from 'node:fs';
import path from 'node:path';
import nextConfig from './next.config';
import { NEVER_CACHE_PAGE_PATTERNS, isNeverCachePageRoute } from '@/lib/cache/never-cache-routes';
import { mediaRewrites } from './src/lib/mediaRewrites';

describe('next.config', () => {
  describe('dev:remote (remote-preview-access on the ngrok dev domain)', () => {
    const saved = { mode: process.env.REMOTE_PREVIEW_MODE, domain: process.env.NGROK_DEV_DOMAIN };
    const restore = (name: string, value: string | undefined) => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    };
    afterEach(() => {
      restore('REMOTE_PREVIEW_MODE', saved.mode);
      restore('NGROK_DEV_DOMAIN', saved.domain);
    });

    // Next's dev-only cross-origin protection blocks HMR and the dev overlay for any origin
    // but localhost unless it is listed here.
    it('allows the ngrok dev domain as a dev origin (host only, even if pasted as a URL)', () => {
      process.env.NGROK_DEV_DOMAIN = 'https://my-app.ngrok-free.dev/';
      expect(nextConfig.allowedDevOrigins).toEqual(['my-app.ngrok-free.dev']);
    });

    it('allows no extra dev origin when NGROK_DEV_DOMAIN is unset, and never the old Cloudflare wildcard', () => {
      delete process.env.NGROK_DEV_DOMAIN;
      expect(nextConfig.allowedDevOrigins).toEqual([]);
    });

    // The image optimizer fetches local sources internally without the visitor's cookies, so the
    // passcode gate answers it with the /remote-preview redirect instead of the image.
    it('turns images.unoptimized on only when REMOTE_PREVIEW_MODE=1', () => {
      process.env.REMOTE_PREVIEW_MODE = '1';
      expect(nextConfig.images?.unoptimized).toBe(true);
      for (const value of [undefined, '0', 'true']) {
        restore('REMOTE_PREVIEW_MODE', value);
        expect(Boolean(nextConfig.images?.unoptimized)).toBe(false);
      }
    });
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

  it('bounds Turbopack native memory by eviction via experimental.turbopackMemoryEviction (Next 16.4 replaced turbopackMemoryLimit)', () => {
    const experimental = nextConfig.experimental as Record<string, unknown> | undefined;
    expect(experimental?.turbopackMemoryEviction).toBe('auto');
  });

  describe('security baseline headers (fix-security-baseline-headers)', () => {
    it('disables X-Powered-By via poweredByHeader: false', () => {
      expect(nextConfig.poweredByHeader).toBe(false);
    });

    it('applies the four baseline security headers to /:path*', async () => {
      const rules = (await nextConfig.headers?.()) ?? [];
      const catchAll = rules.find((r) => r.source === '/:path*');
      expect(catchAll).toBeDefined();
      const map = Object.fromEntries((catchAll?.headers ?? []).map((h) => [h.key, h.value]));
      expect(map['X-Content-Type-Options']).toBe('nosniff');
      expect(map['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
      expect(map['X-Frame-Options']).toBe('DENY');
      expect(map['Permissions-Policy']).toContain('camera=()');
    });
  });
});
