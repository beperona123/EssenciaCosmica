/**
 * `harden-storefront-frontend` / `admin-access-hardening` — proxy (middleware)
 * route-class gating.
 *
 * - `/completar-perfil` joins the protected routes (unauth → /login).
 * - `/tarot`, `/tarot/config`, `/tarotconfig`, `/design-editor` require an ADMIN
 *   session; a non-admin (or unauthenticated) request gets a 404, never a login
 *   prompt — they are developer tools, not storefront routes.
 * - The admin/dev-tool branch (`/admin*`, `/tarot*`, `/tarotconfig*`,
 *   `/design-editor*`) additionally requires the request's IP to be present in
 *   `ADMIN_IP_ALLOWLIST`, checked before any cookie/token logic runs and in
 *   every environment (no dev/test bypass). Non-admin protected routes
 *   (`/perfil`, `/carrinho`, `/completar-perfil`) are unaffected by this check.
 */

const verifyAccessToken = jest.fn();
jest.mock('@/lib/auth/jwt', () => ({
  verifyAccessToken: (...args: unknown[]) => verifyAccessToken(...args),
}));

const isRemotePreviewEnabled = jest.fn();
const verifyRemotePreviewToken = jest.fn();
jest.mock('@/lib/remote-preview-gate', () => ({
  isRemotePreviewEnabled: () => isRemotePreviewEnabled(),
  verifyRemotePreviewToken: (...args: unknown[]) => verifyRemotePreviewToken(...args),
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    headers = { append: jest.fn() };
    kind = 'response';
    url?: string;
    constructor(_body?: unknown, init?: { status?: number }) {
      this.status = init?.status ?? 200;
    }
    static next() {
      const r = new MockNextResponse();
      r.kind = 'next';
      return r;
    }
    static redirect(url: URL | string) {
      const r = new MockNextResponse();
      r.kind = 'redirect';
      r.url = String(url);
      return r;
    }
  }
  return { NextResponse: MockNextResponse };
});

import { proxy } from './proxy';

type Cookies = Record<string, string>;

// Default IP used by every test unless overridden — kept in ADMIN_IP_ALLOWLIST
// by default so existing session/role assertions don't also have to think
// about the IP check. Tests exercising the IP-allowlist behavior itself pass
// a different IP explicitly.
const ALLOWED_IP = '1.2.3.4';
const DISALLOWED_IP = '9.9.9.9';

function makeRequest(pathname: string, cookies: Cookies = {}, ip: string = ALLOWED_IP) {
  return {
    nextUrl: { pathname },
    url: `https://example.com${pathname}`,
    cookies: { get: (name: string) => (cookies[name] ? { value: cookies[name] } : undefined) },
    headers: { get: (name: string) => (name === 'x-forwarded-for' ? ip : '') },
  } as unknown as Parameters<typeof proxy>[0];
}

const ORIGINAL_ENV = process.env.NODE_ENV;
const ORIGINAL_APP_ENV = process.env.APP_ENV;
const ORIGINAL_ALLOWLIST = process.env.ADMIN_IP_ALLOWLIST;

beforeEach(() => {
  verifyAccessToken.mockReset();
  isRemotePreviewEnabled.mockReset().mockReturnValue(false);
  verifyRemotePreviewToken.mockReset().mockResolvedValue(false);
  (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
  process.env.APP_ENV = 'production';
  process.env.ADMIN_IP_ALLOWLIST = ALLOWED_IP;
});

afterAll(() => {
  (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_ENV ?? 'test';
  process.env.APP_ENV = ORIGINAL_APP_ENV;
  if (ORIGINAL_ALLOWLIST === undefined) {
    delete process.env.ADMIN_IP_ALLOWLIST;
  } else {
    process.env.ADMIN_IP_ALLOWLIST = ORIGINAL_ALLOWLIST;
  }
});

const asAdmin = () => verifyAccessToken.mockResolvedValue({ role: 'ADMIN' });
const asCustomer = () => verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER' });

describe('proxy route gating', () => {
  it('lets a public route through', async () => {
    const res = (await proxy(makeRequest('/produtos'))) as unknown as { kind: string };
    expect(res.kind).toBe('next');
  });

  describe('protected storefront routes', () => {
    it.each(['/perfil', '/carrinho', '/completar-perfil'])(
      '%s without a session redirects to /login',
      async (path) => {
        const res = (await proxy(makeRequest(path))) as unknown as { kind: string; url: string };
        expect(res.kind).toBe('redirect');
        expect(res.url).toContain('/login');
      },
    );

    it('/completar-perfil with a session is allowed', async () => {
      asCustomer();
      const res = (await proxy(makeRequest('/completar-perfil', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/perfil is unaffected by ADMIN_IP_ALLOWLIST (disallowed IP, no allowlist configured)', async () => {
      delete process.env.ADMIN_IP_ALLOWLIST;
      const res = (await proxy(makeRequest('/perfil', {}, DISALLOWED_IP))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toContain('/login');
    });
  });

  describe('no protected-route login bypass in any tier (environment-tiers)', () => {
    it.each(['dev', 'test', 'staging', 'production'])(
      'APP_ENV=%s redirects an unauthenticated /perfil request to /login, even on a development build',
      async (tier) => {
        process.env.APP_ENV = tier;
        (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
        const res = (await proxy(makeRequest('/perfil'))) as unknown as { kind: string; url: string };
        expect(res.kind).toBe('redirect');
        expect(res.url).toContain('/login');
      },
    );
  });

  describe('guest-only pages (google-login-session-handoff D2)', () => {
    it.each(['/login', '/cadastro'])('%s with a valid session redirects to /', async (path) => {
      asCustomer();
      const res = (await proxy(makeRequest(path, { accessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/');
    });

    it.each(['/login', '/cadastro'])('%s without a session is shown', async (path) => {
      const res = (await proxy(makeRequest(path))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/login with an expired access token but a live session refreshes it and goes home', async () => {
      verifyAccessToken.mockImplementation(async (token: string) => (token === 'fresh' ? { role: 'CUSTOMER' } : null));
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        headers: { getSetCookie: () => ['accessToken=fresh; Path=/; HttpOnly', 'refreshToken=r2; Path=/; HttpOnly'] },
      }) as unknown as typeof fetch;

      const res = (await proxy(makeRequest('/login', { refreshToken: 'r' }))) as unknown as {
        kind: string; url: string; headers: { append: jest.Mock };
      };

      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/');
      expect(res.headers.append).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('accessToken=fresh'));
    });

    it('/login with an invalid token and a refused refresh is shown', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, headers: { getSetCookie: () => [] } }) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/login', { accessToken: 'revoked', refreshToken: 'r' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/login with no cookies at all is shown without a refresh call', async () => {
      global.fetch = jest.fn() as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/login'))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('/admin/login keeps its own behavior', async () => {
      asCustomer();
      const res = (await proxy(makeRequest('/admin/login', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).not.toBe('redirect');
    });
  });

  describe('/carrinho profile-completeness gate', () => {
    it('a profile-incomplete token redirects to /completar-perfil', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: false });
      const res = (await proxy(makeRequest('/carrinho', { accessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toContain('/completar-perfil');
    });

    it('the redirect remembers the cart, so saving the profile returns there (complete-profile-page-redesign D3)', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: false });
      const res = (await proxy(makeRequest('/carrinho', { accessToken: 't' }))) as unknown as { url: string };
      const url = new URL(res.url);
      expect(url.pathname).toBe('/completar-perfil');
      expect(url.searchParams.get('returnTo')).toBe('/carrinho');
    });

    it('a profile-complete token passes through', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: true });
      const res = (await proxy(makeRequest('/carrinho', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/perfil is unaffected by the incomplete-profile flag (client-side check handles it there)', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: false });
      const res = (await proxy(makeRequest('/perfil', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/admin is unaffected by the incomplete-profile flag', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'ADMIN', isProfileComplete: false });
      const res = (await proxy(makeRequest('/admin', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });
  });

  describe('admin routes', () => {
    it('unauthenticated → redirect to /admin/login', async () => {
      const res = (await proxy(makeRequest('/admin/orders'))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toContain('/admin/login');
    });

    it('customer session → 404', async () => {
      asCustomer();
      const res = (await proxy(makeRequest('/admin', { accessToken: 't' }))) as unknown as { status: number };
      expect(res.status).toBe(404);
    });

    it('admin session → allowed', async () => {
      asAdmin();
      const res = (await proxy(makeRequest('/admin', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });
  });

  describe('developer-only tool routes', () => {
    it.each(['/tarot', '/tarot/config', '/tarotconfig', '/design-editor'])(
      '%s without a session → 404 (no login prompt)',
      async (path) => {
        const res = (await proxy(makeRequest(path))) as unknown as { status: number; kind: string };
        expect(res.status).toBe(404);
        expect(res.kind).not.toBe('redirect');
      },
    );

    it.each(['/tarot', '/tarotconfig', '/tarot/config', '/design-editor'])(
      '%s with a customer session → 404',
      async (path) => {
        asCustomer();
        const res = (await proxy(makeRequest(path, { accessToken: 't' }))) as unknown as { status: number };
        expect(res.status).toBe(404);
      },
    );

    it.each(['/tarot', '/tarotconfig', '/design-editor'])(
      '%s with an admin session → allowed',
      async (path) => {
        asAdmin();
        const res = (await proxy(makeRequest(path, { accessToken: 't' }))) as unknown as { kind: string };
        expect(res.kind).toBe('next');
      },
    );
  });

  describe('admin IP allowlist', () => {
    it.each(['/admin', '/admin/login', '/tarot', '/design-editor'])(
      '%s from a disallowed IP → 404, even with no cookies at all',
      async (path) => {
        const res = (await proxy(makeRequest(path, {}, DISALLOWED_IP))) as unknown as { status: number; kind: string };
        expect(res.status).toBe(404);
        expect(res.kind).not.toBe('redirect');
        expect(verifyAccessToken).not.toHaveBeenCalled();
      },
    );

    it.each(['/admin', '/admin/login', '/tarot', '/design-editor'])(
      '%s from a disallowed IP → 404 even with a valid admin session',
      async (path) => {
        asAdmin();
        const res = (await proxy(
          makeRequest(path, { accessToken: 't' }, DISALLOWED_IP),
        )) as unknown as { status: number };
        expect(res.status).toBe(404);
      },
    );

    it('/admin from an allowed IP proceeds to the existing session/role logic (unauthenticated → redirect)', async () => {
      const res = (await proxy(makeRequest('/admin/orders', {}, ALLOWED_IP))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toContain('/admin/login');
    });

    it('/admin from an allowed IP with an admin session is allowed', async () => {
      asAdmin();
      const res = (await proxy(makeRequest('/admin', { accessToken: 't' }, ALLOWED_IP))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('denies every admin/dev-tool route when ADMIN_IP_ALLOWLIST is unset, regardless of session', async () => {
      delete process.env.ADMIN_IP_ALLOWLIST;
      asAdmin();
      const res = (await proxy(makeRequest('/admin', { accessToken: 't' }, ALLOWED_IP))) as unknown as { status: number };
      expect(res.status).toBe(404);
    });
  });

  describe('remote preview gate', () => {
    it('does not affect any route when disabled (default)', async () => {
      const res = (await proxy(makeRequest('/produtos'))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
      expect(verifyRemotePreviewToken).not.toHaveBeenCalled();
    });

    it.each(['/produtos', '/admin', '/tarot'])(
      '%s redirects to /remote-preview when enabled with no valid cookie',
      async (path) => {
        isRemotePreviewEnabled.mockReturnValue(true);
        const res = (await proxy(makeRequest(path))) as unknown as { kind: string; url: string };

        const expectedUrl = new URL('/remote-preview', 'https://example.com');
        expectedUrl.searchParams.set('returnTo', path);

        expect(res.kind).toBe('redirect');
        expect(res.url).toBe(expectedUrl.toString());
      },
    );

    it('redirects when the cookie fails verification', async () => {
      isRemotePreviewEnabled.mockReturnValue(true);
      verifyRemotePreviewToken.mockResolvedValue(false);
      const res = (await proxy(
        makeRequest('/produtos', { remotePreview: 'tampered' }),
      )) as unknown as { kind: string };
      expect(res.kind).toBe('redirect');
      expect(verifyRemotePreviewToken).toHaveBeenCalledWith('tampered');
    });

    it('never redirects /remote-preview to itself', async () => {
      isRemotePreviewEnabled.mockReturnValue(true);
      const res = (await proxy(makeRequest('/remote-preview'))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
      expect(verifyRemotePreviewToken).not.toHaveBeenCalled();
    });

    it('falls through to existing logic with a valid cookie (public route)', async () => {
      isRemotePreviewEnabled.mockReturnValue(true);
      verifyRemotePreviewToken.mockResolvedValue(true);
      const res = (await proxy(
        makeRequest('/produtos', { remotePreview: 'valid-token' }),
      )) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('falls through to existing logic with a valid cookie (unauthenticated admin route still redirects to /admin/login)', async () => {
      isRemotePreviewEnabled.mockReturnValue(true);
      verifyRemotePreviewToken.mockResolvedValue(true);
      const res = (await proxy(
        makeRequest('/admin/orders', { remotePreview: 'valid-token' }, ALLOWED_IP),
      )) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toContain('/admin/login');
    });
  });
});
