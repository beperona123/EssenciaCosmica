/**
 * `harden-storefront-frontend` — proxy (middleware) route-class gating.
 *
 * - `/completar-perfil` joins the protected routes (unauth → /login).
 * - `/tarot`, `/tarot/config`, `/tarotconfig`, `/design-editor` require an ADMIN
 *   session; a non-admin (or unauthenticated) request gets a 404, never a login
 *   prompt — they are developer tools, not storefront routes.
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

function makeRequest(pathname: string, cookies: Cookies = {}) {
  return {
    nextUrl: { pathname },
    url: `https://example.com${pathname}`,
    cookies: { get: (name: string) => (cookies[name] ? { value: cookies[name] } : undefined) },
    headers: { get: () => '' },
  } as unknown as Parameters<typeof proxy>[0];
}

const ORIGINAL_ENV = process.env.NODE_ENV;

beforeEach(() => {
  verifyAccessToken.mockReset();
  (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
});

afterAll(() => {
  (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_ENV ?? 'test';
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
});
