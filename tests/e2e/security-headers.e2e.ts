import { test, expect } from '@playwright/test';

const ROUTES_TO_CHECK = [
  '/',
  '/produtos',
  '/carrinho',
  '/login',
  '/admin/login',
  '/api/health',
  '/images/hero_desejo_desktop.webp',
] as const;

test.describe('Baseline security headers (SEC-A13)', () => {
  for (const route of ROUTES_TO_CHECK) {
    test(`${route} carries baseline security headers and omits X-Powered-By`, async ({ request }) => {
      const res = await request.get(route, { maxRedirects: 0 });
      const headers = res.headers();

      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(headers['x-frame-options']).toBe('DENY');
      expect(headers['permissions-policy']).toContain('camera=()');
      expect(headers['permissions-policy']).toContain('microphone=()');
      expect(headers['permissions-policy']).toContain('geolocation=()');
      expect(headers['x-powered-by']).toBeUndefined();
    });
  }
});
