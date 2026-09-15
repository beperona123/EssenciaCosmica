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
const ORIGINAL_ALLOWLIST = process.env.ADMIN_IP_ALLOWLIST;

beforeEach(() => {
  verifyAccessToken.mockReset();
  (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
  process.env.ADMIN_IP_ALLOWLIST = ALLOWED_IP;
});

afterAll(() => {
  (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_ENV ?? 'test';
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

  describe('/carrinho profile-completeness gate', () => {
    it('a profile-incomplete token redirects to /completar-perfil', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: false });
      const res = (await proxy(makeRequest('/carrinho', { accessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toContain('/completar-perfil');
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
});
