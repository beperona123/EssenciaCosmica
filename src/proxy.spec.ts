/**
 * `harden-storefront-frontend` / `admin-access-hardening` — proxy (middleware)
 * route-class gating.
 *
 * - `/completar-perfil` joins the protected routes (unauth → /login).
 * - `/design-editor` requires an ADMIN
 *   session; a non-admin (or unauthenticated) request gets a 404, never a login
 *   prompt — it is a developer tool, not a storefront route.
 * - The admin/dev-tool branch (`/admin*`, `/design-editor*`) additionally requires the request's IP to be present in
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

const isStoreLaunched = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  isStoreLaunched: () => isStoreLaunched(),
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    headers = { append: jest.fn(), set: jest.fn(), get: jest.fn() };
    cookies = { set: jest.fn() };
    kind = 'response';
    url?: string;
    init?: { request?: { headers?: Headers } };
    constructor(_body?: unknown, init?: { status?: number }) {
      this.status = init?.status ?? 200;
    }
    static next(init?: { request?: { headers?: Headers } }) {
      const r = new MockNextResponse();
      r.kind = 'next';
      r.init = init;
      return r;
    }
    static redirect(url: URL | string, status?: number) {
      const r = new MockNextResponse();
      r.kind = 'redirect';
      r.url = String(url);
      if (status) r.status = status;
      return r;
    }
    static rewrite(url: URL | string, init?: { request?: { headers?: Headers } }) {
      const r = new MockNextResponse();
      r.kind = 'rewrite';
      r.url = String(url);
      r.init = init;
      return r;
    }
  }
  return { NextResponse: MockNextResponse };
});

import { RequestCookies } from 'next/dist/compiled/@edge-runtime/cookies';
import { config, proxy } from './proxy';

type Cookies = Record<string, string>;

type NextRes = {
  kind: string;
  headers: { append: jest.Mock; set: jest.Mock; get: jest.Mock };
  cookies: { set: jest.Mock };
  init?: { request?: { headers?: Headers } };
};

// Default IP used by every test unless overridden — kept in ADMIN_IP_ALLOWLIST
// by default so existing session/role assertions don't also have to think
// about the IP check. Tests exercising the IP-allowlist behavior itself pass
// a different IP explicitly.
const ALLOWED_IP = '1.2.3.4';
const DISALLOWED_IP = '9.9.9.9';
const ORIGIN_SECRET = 'test-origin-verify-secret';

// Real `Headers` + Next's own `RequestCookies`, so `request.cookies.set(...)`
// rewrites the request's `Cookie` header exactly as it does at runtime. `path`
// may carry a query (`/completar-perfil?returnTo=...`).
function makeRequest(
  path: string,
  cookies: Cookies = {},
  ip: string = ALLOWED_IP,
  extraHeaders?: Record<string, string | null>,
) {
  const { pathname, search, searchParams } = new URL(path, 'https://example.com');
  const headers = new Headers({
    'x-forwarded-for': ip,
    'cf-connecting-ip': ip,
    'x-origin-verify': ORIGIN_SECRET,
  });
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (value === null) headers.delete(key);
      else headers.set(key, value);
    }
  }
  const cookieHeader = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ');
  if (cookieHeader) headers.set('cookie', cookieHeader);
  return {
    method: 'GET',
    nextUrl: { pathname, search, searchParams },
    url: `https://example.com${path}`,
    cookies: new RequestCookies(headers),
    headers,
  } as unknown as Parameters<typeof proxy>[0];
}

function makeInternalImageRequest(
  path: string,
  extraHeaders?: Record<string, string>,
  method: string = 'GET',
) {
  const { pathname, search, searchParams } = new URL(path, 'https://example.com');
  const headers = new Headers(extraHeaders);
  return {
    method,
    nextUrl: { pathname, search, searchParams },
    url: `https://example.com${path}`,
    cookies: new RequestCookies(headers),
    headers,
  } as unknown as Parameters<typeof proxy>[0];
}

const ORIGINAL_ENV = process.env.NODE_ENV;
const ORIGINAL_APP_ENV = process.env.APP_ENV;
const ORIGINAL_ALLOWLIST = process.env.ADMIN_IP_ALLOWLIST;
const ORIGINAL_ORIGIN_VERIFY_SECRET = process.env.ORIGIN_VERIFY_SECRET;

beforeEach(() => {
  verifyAccessToken.mockReset();
  isRemotePreviewEnabled.mockReset().mockReturnValue(false);
  verifyRemotePreviewToken.mockReset().mockResolvedValue(false);
  isStoreLaunched.mockReset().mockResolvedValue(true);
  (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
  process.env.APP_ENV = 'production';
  process.env.ADMIN_IP_ALLOWLIST = ALLOWED_IP;
  process.env.ORIGIN_VERIFY_SECRET = ORIGIN_SECRET;
});

afterAll(() => {
  (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_ENV ?? 'test';
  process.env.APP_ENV = ORIGINAL_APP_ENV;
  if (ORIGINAL_ALLOWLIST === undefined) {
    delete process.env.ADMIN_IP_ALLOWLIST;
  } else {
    process.env.ADMIN_IP_ALLOWLIST = ORIGINAL_ALLOWLIST;
  }
  if (ORIGINAL_ORIGIN_VERIFY_SECRET === undefined) {
    delete process.env.ORIGIN_VERIFY_SECRET;
  } else {
    process.env.ORIGIN_VERIFY_SECRET = ORIGINAL_ORIGIN_VERIFY_SECRET;
  }
});

const asAdmin = () => verifyAccessToken.mockResolvedValue({ role: 'ADMIN' });
const asCustomer = () => verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER' });

describe('proxy unknown product id', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('serves the not-found page with status 404 for /produtos/<unknown id>', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ ok: true, text: async () => '<html>Produto não encontrado</html>' });
    global.fetch = fetchMock;
    const res = (await proxy(makeRequest('/produtos/ghost'))) as unknown as { kind: string; status: number };
    expect(fetchMock.mock.calls[0]![0]).toBe('http://127.0.0.1:3000/api/products/ghost');
    expect(fetchMock.mock.calls[1]![0]).toBe('http://127.0.0.1:3000/produtos/nao-encontrado');
    expect(res.kind).toBe('response');
    expect(res.status).toBe(404);
  });

  it('renders normally when the not-found page cannot be fetched', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({ status: 404 }).mockRejectedValueOnce(new Error('boom'));
    const res = (await proxy(makeRequest('/produtos/ghost'))) as unknown as { kind: string };
    expect(res.kind).toBe('next');
  });

  it('does not look the product up again on its own not-found render request', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    const req = makeRequest('/produtos/nao-encontrado');
    req.headers.set('x-product-not-found-render', '1');
    const res = (await proxy(req)) as unknown as { kind: string };
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.kind).toBe('next');
  });

  it('sends the render marker header on the not-found page fetch', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ ok: true, text: async () => '<html></html>' });
    global.fetch = fetchMock;
    await proxy(makeRequest('/produtos/ghost'));
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ headers: { 'x-product-not-found-render': '1' } });
  });

  it('lets a known product through', async () => {
    global.fetch = jest.fn().mockResolvedValue({ status: 200 });
    const res = (await proxy(makeRequest('/produtos/known'))) as unknown as { kind: string };
    expect(res.kind).toBe('next');
  });

  it('fails open when the lookup errors', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('boom'));
    const res = (await proxy(makeRequest('/produtos/known'))) as unknown as { kind: string };
    expect(res.kind).toBe('next');
  });

  it('does not look up the listing page', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    await proxy(makeRequest('/produtos'));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('proxy product slug URLs (product-slugs)', () => {
  const UUID = '123e4567-e89b-12d3-a456-426614174000';
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const found = (slug: string) => ({ status: 200, json: async () => ({ data: { id: UUID, slug } }) });

  it('Scenario: old UUID link - redirects 308 to /produtos/<slug>', async () => {
    const fetchMock = jest.fn().mockResolvedValue(found('desejo'));
    global.fetch = fetchMock;
    const res = (await proxy(makeRequest(`/produtos/${UUID}`))) as unknown as { kind: string; status: number; url: string };
    expect(fetchMock.mock.calls[0]![0]).toBe(`http://127.0.0.1:3000/api/products/${UUID}`);
    expect(res).toMatchObject({ kind: 'redirect', status: 308, url: 'https://example.com/produtos/desejo' });
  });

  it('keeps the query string on the redirect', async () => {
    global.fetch = jest.fn().mockResolvedValue(found('desejo'));
    const res = (await proxy(makeRequest(`/produtos/${UUID}?utm_source=email`))) as unknown as { url: string };
    expect(res.url).toBe('https://example.com/produtos/desejo?utm_source=email');
  });

  it('Scenario: unknown UUID - serves the real 404, not a redirect', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ ok: true, text: async () => '<html>Produto não encontrado</html>' });
    const res = (await proxy(makeRequest(`/produtos/${UUID}`))) as unknown as { kind: string; status: number };
    expect(res).toMatchObject({ kind: 'response', status: 404 });
  });

  it('a slug URL is served as is, without reading the response body', async () => {
    const json = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({ status: 200, json });
    const res = (await proxy(makeRequest('/produtos/desejo'))) as unknown as { kind: string };
    expect(res.kind).toBe('next');
    expect(json).not.toHaveBeenCalled();
  });

  it('fails open when the UUID lookup answers with an unreadable body', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      json: async () => {
        throw new Error('bad json');
      },
    });
    const res = (await proxy(makeRequest(`/produtos/${UUID}`))) as unknown as { kind: string };
    expect(res.kind).toBe('next');
  });
});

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

    it('carries the requested path and query to /login as returnTo (auth "Login returns to the page that required it")', async () => {
      const res = (await proxy(makeRequest('/perfil/pedidos/order-1?y=1'))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      const url = new URL(res.url);
      expect(url.pathname).toBe('/login');
      expect(url.searchParams.get('returnTo')).toBe('/perfil/pedidos/order-1?y=1');
    });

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

    it.each(['/perfil', '/carrinho', '/completar-perfil'])(
      '%s sets Cache-Control: private, no-store on the response',
      async (path) => {
        asCustomer();
        const res = (await proxy(makeRequest(path, { accessToken: 't' }))) as unknown as {
          headers: { set: jest.Mock };
        };
        expect(res.headers.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
      },
    );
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

    it.each(['/login', '/cadastro'])('%s with a valid session honours a same-origin returnTo', async (path) => {
      asCustomer();
      const res = (await proxy(makeRequest(`${path}?returnTo=%2Fperfil%2Fpedidos%2Forder-1`, { accessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/perfil/pedidos/order-1');
    });

    it('/login with a valid session ignores a foreign returnTo and goes home', async () => {
      asCustomer();
      const res = (await proxy(makeRequest('/login?returnTo=%2F%2Fevil.test%2F', { accessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(new URL(res.url).origin).toBe('https://example.com');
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

  // `session-state-consistency` D1–D3, D5: the session is resolved (and silently
  // refreshed) on every proxied request, not only on guarded routes.
  describe('silent refresh on every route', () => {
    const refreshSucceeds = () => {
      verifyAccessToken.mockImplementation(async (token: string) => (token === 'fresh' ? { role: 'CUSTOMER' } : null));
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { getSetCookie: () => ['accessToken=fresh; Path=/; HttpOnly', 'refreshToken=r2; Path=/; HttpOnly'] },
      }) as unknown as typeof fetch;
    };

    it.each(['/', '/produtos'])('%s with only a refresh token sets fresh cookies on the response', async (path) => {
      refreshSucceeds();
      const res = (await proxy(makeRequest(path, { refreshToken: 'r' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(res.headers.append).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('accessToken=fresh'));
      expect(res.headers.append).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('refreshToken=r2'));
    });

    it('forwards the refreshed cookies upstream so the same request renders signed in', async () => {
      refreshSucceeds();
      const res = (await proxy(makeRequest('/', { refreshToken: 'r', cartId: 'c1' }))) as unknown as NextRes;
      const upstream = new RequestCookies(res.init!.request!.headers!);
      expect(upstream.get('accessToken')?.value).toBe('fresh');
      expect(upstream.get('refreshToken')?.value).toBe('r2');
      // Unrelated cookies survive the rewrite.
      expect(upstream.get('cartId')?.value).toBe('c1');
    });

    it('a refused refresh (401/403) clears the refreshToken cookie and continues as a guest', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, headers: { getSetCookie: () => [] } }) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/', { refreshToken: 'dead' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(res.cookies.set).toHaveBeenCalledWith('refreshToken', '', expect.objectContaining({ maxAge: 0, httpOnly: true }));
    });


    it('a transient refresh failure (5xx) clears nothing', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503, headers: { getSetCookie: () => [] } }) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/', { refreshToken: 'r' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(res.cookies.set).not.toHaveBeenCalled();
      expect(res.headers.append).not.toHaveBeenCalled();
    });

    it('a refused refresh on a guarded route still redirects to /login and clears the cookie', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, headers: { getSetCookie: () => [] } }) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/perfil', { refreshToken: 'dead' }))) as unknown as NextRes & { url: string };
      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/login');
      expect(res.cookies.set).toHaveBeenCalledWith('refreshToken', '', expect.objectContaining({ maxAge: 0 }));
    });

    it('a valid access token triggers no refresh call', async () => {
      asCustomer();
      global.fetch = jest.fn() as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/', { accessToken: 't', refreshToken: 'r' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('public routes verify the signature but skip the blocklist lookup (no Redis per storefront request)', async () => {
      asCustomer();
      global.fetch = jest.fn() as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/', { accessToken: 't', refreshToken: 'r' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(verifyAccessToken).toHaveBeenCalledWith('t', { audience: 'storefront', checkBlocklist: false });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('a public route whose token fails verification (e.g. a rotated JWT secret) still refreshes', async () => {
      refreshSucceeds(); // 'forged' does not verify; 'fresh' does
      await proxy(makeRequest('/', { accessToken: 'forged', refreshToken: 'r' }));
      expect(global.fetch).toHaveBeenCalled();
    });

    it('the token a refresh just minted is verified without a blocklist lookup', async () => {
      refreshSucceeds();
      await proxy(makeRequest('/', { refreshToken: 'r' }));
      expect(verifyAccessToken).toHaveBeenCalledWith('fresh', { audience: 'storefront', checkBlocklist: false });
    });

    it('guarded routes keep the full verification, blocklist included', async () => {
      asCustomer();
      await proxy(makeRequest('/perfil', { accessToken: 't' }));
      expect(verifyAccessToken).toHaveBeenCalledWith('t', { audience: 'storefront', checkBlocklist: true });
    });

    it('a network failure on the refresh call is transient and clears nothing', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/', { refreshToken: 'r' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(res.cookies.set).not.toHaveBeenCalled();
    });

    it('a refused refresh clears only the refresh token and hint, never an access token a concurrent refresh may just have set', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, headers: { getSetCookie: () => [] } }) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/', { refreshToken: 'dead' }))) as unknown as NextRes;
      expect(res.cookies.set).toHaveBeenCalledTimes(2);
      expect(res.cookies.set).toHaveBeenCalledWith('refreshToken', '', expect.objectContaining({ maxAge: 0 }));
      expect(res.cookies.set).toHaveBeenCalledWith('hasSession', '', expect.objectContaining({ maxAge: 0, httpOnly: false }));
    });

    it('a refused admin refresh clears adminRefreshToken and never touches storefront hasSession', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, headers: { getSetCookie: () => [] } }) as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/admin', { adminRefreshToken: 'dead' }))) as unknown as NextRes;
      expect(res.cookies.set).toHaveBeenCalledWith('adminRefreshToken', '', expect.objectContaining({ maxAge: 0 }));
      expect(res.cookies.set).not.toHaveBeenCalledWith('hasSession', expect.anything(), expect.anything());
    });


    it('static files never trigger a refresh', async () => {
      global.fetch = jest.fn() as unknown as typeof fetch;
      const res = (await proxy(makeRequest('/images/hero_desejo_desktop.webp', { refreshToken: 'r' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("forwards the client's IP headers to the refresh, so the session keeps the real IP", async () => {
      refreshSucceeds();
      await proxy(makeRequest('/', { refreshToken: 'r' }, '200.1.2.3'));
      const [, init] = (global.fetch as jest.Mock).mock.calls[0];
      expect(init.headers).toMatchObject({ 'x-forwarded-for': '200.1.2.3' });
    });

    it('passes the request on untouched when no refresh happened', async () => {
      asCustomer();
      const res = (await proxy(makeRequest('/', { accessToken: 't' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(res.init?.request).toBeUndefined();
    });

    it('a guarded route refreshed in place still enforces the admin role', async () => {
      refreshSucceeds();
      const res = (await proxy(makeRequest('/admin', { refreshToken: 'r' }))) as unknown as { status: number };
      expect(res.status).toBe(404);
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

    it('also applies when the session had to be refreshed, keeping the new cookies', async () => {
      verifyAccessToken.mockImplementation(async (token: string) =>
        token === 'fresh' ? { role: 'CUSTOMER', isProfileComplete: false } : null);
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        headers: { getSetCookie: () => ['accessToken=fresh; Path=/; HttpOnly', 'refreshToken=r2; Path=/; HttpOnly'] },
      }) as unknown as typeof fetch;

      const res = (await proxy(makeRequest('/carrinho', { refreshToken: 'r' }))) as unknown as {
        kind: string; url: string; headers: { append: jest.Mock };
      };

      expect(res.kind).toBe('redirect');
      const url = new URL(res.url);
      expect(url.pathname).toBe('/completar-perfil');
      expect(url.searchParams.get('returnTo')).toBe('/carrinho');
      expect(res.headers.append).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('accessToken=fresh'));
    });

    it('/perfil is unaffected by the incomplete-profile flag (client-side check handles it there)', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: false });
      const res = (await proxy(makeRequest('/perfil', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/admin is unaffected by the incomplete-profile flag', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'ADMIN', isProfileComplete: false });
      const res = (await proxy(makeRequest('/admin', { adminAccessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });
  });

  describe('/completar-perfil with a complete profile (profile-field-edit-state D7)', () => {
    const asComplete = () => verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: true });

    it('redirects to /perfil', async () => {
      asComplete();
      const res = (await proxy(makeRequest('/completar-perfil', { accessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/perfil');
    });

    it('honours a same-origin returnTo', async () => {
      asComplete();
      const res = (await proxy(makeRequest('/completar-perfil?returnTo=%2Fcarrinho', { accessToken: 't' }))) as unknown as { url: string };
      expect(new URL(res.url).pathname).toBe('/carrinho');
    });

    it('ignores an external returnTo and goes to /perfil', async () => {
      asComplete();
      const res = (await proxy(makeRequest('/completar-perfil?returnTo=%2F%2Fevil.example', { accessToken: 't' }))) as unknown as { url: string };
      const url = new URL(res.url);
      expect(url.origin).toBe('https://example.com');
      expect(url.pathname).toBe('/perfil');
    });

    it('an incomplete profile is still shown the page', async () => {
      verifyAccessToken.mockResolvedValue({ role: 'CUSTOMER', isProfileComplete: false });
      const res = (await proxy(makeRequest('/completar-perfil', { accessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('also redirects when the session had to be refreshed, keeping the new cookies', async () => {
      verifyAccessToken.mockImplementation(async (token: string) =>
        token === 'fresh' ? { role: 'CUSTOMER', isProfileComplete: true } : null);
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        headers: { getSetCookie: () => ['accessToken=fresh; Path=/; HttpOnly', 'refreshToken=r2; Path=/; HttpOnly'] },
      }) as unknown as typeof fetch;

      const res = (await proxy(makeRequest('/completar-perfil', { refreshToken: 'r' }))) as unknown as {
        kind: string; url: string; headers: { append: jest.Mock };
      };

      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/perfil');
      expect(res.headers.append).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('accessToken=fresh'));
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

    it('customer refresh token alone → 404', async () => {
      const res = (await proxy(makeRequest('/admin', { refreshToken: 'r' }))) as unknown as { status: number };
      expect(res.status).toBe(404);
    });

    it('admin session → allowed', async () => {
      asAdmin();
      const res = (await proxy(makeRequest('/admin', { adminAccessToken: 't' }))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('admin refresh token refreshes via /api/admin/auth/refresh', async () => {
      verifyAccessToken.mockImplementation(async (token: string, opts?: { audience?: string }) => {
        return token === 'freshAdmin' && opts?.audience === 'admin' ? { role: 'ADMIN' } : null;
      });
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: {
          getSetCookie: () => [
            'adminAccessToken=freshAdmin; Path=/; HttpOnly; SameSite=Strict',
            'adminRefreshToken=ar2; Path=/; HttpOnly; SameSite=Strict',
          ],
        },
      }) as unknown as typeof fetch;

      const res = (await proxy(makeRequest('/admin', { adminRefreshToken: 'ar1' }))) as unknown as NextRes;
      expect(res.kind).toBe('next');
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/auth/refresh'),
        expect.objectContaining({ method: 'POST' }),
      );
      expect(res.headers.append).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('adminAccessToken=freshAdmin'));
    });

    it('a refused admin refresh (401) clears adminRefreshToken and redirects to /admin/login', async () => {
      verifyAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        headers: { getSetCookie: () => [] },
      }) as unknown as typeof fetch;

      const res = (await proxy(makeRequest('/admin', { adminRefreshToken: 'dead' }))) as unknown as NextRes & { url: string };
      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/admin/login');
      expect(res.cookies.set).toHaveBeenCalledWith('adminRefreshToken', '', expect.objectContaining({ maxAge: 0 }));
    });
  });

  describe('developer-only tool routes', () => {
    it.each(['/design-editor'])(
      '%s without a session → 404 (no login prompt)',
      async (path) => {
        const res = (await proxy(makeRequest(path))) as unknown as { status: number; kind: string };
        expect(res.status).toBe(404);
        expect(res.kind).not.toBe('redirect');
      },
    );

    it.each(['/design-editor'])(
      '%s with a customer session → 404',
      async (path) => {
        asCustomer();
        const res = (await proxy(makeRequest(path, { accessToken: 't' }))) as unknown as { status: number };
        expect(res.status).toBe(404);
      },
    );

    it.each(['/design-editor'])(
      '%s with an admin session → allowed',
      async (path) => {
        asAdmin();
        const res = (await proxy(makeRequest(path, { adminAccessToken: 't' }))) as unknown as { kind: string };
        expect(res.kind).toBe('next');
      },
    );
  });

  describe('admin IP allowlist', () => {
    it.each(['/admin', '/admin/login', '/design-editor'])(
      '%s from a disallowed IP → 404, even with no cookies at all',
      async (path) => {
        const res = (await proxy(makeRequest(path, {}, DISALLOWED_IP))) as unknown as { status: number; kind: string };
        expect(res.status).toBe(404);
        expect(res.kind).not.toBe('redirect');
        expect(verifyAccessToken).not.toHaveBeenCalled();
      },
    );

    it.each(['/admin', '/admin/login', '/design-editor'])(
      '%s from a disallowed IP → 404 even with a valid admin session',
      async (path) => {
        asAdmin();
        const res = (await proxy(
          makeRequest(path, { adminAccessToken: 't' }, DISALLOWED_IP),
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
      const res = (await proxy(makeRequest('/admin', { adminAccessToken: 't' }, ALLOWED_IP))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('/admin from an IPv6 inside a CIDR allowlist entry reaches the session logic; one outside gets 404', async () => {
      process.env.ADMIN_IP_ALLOWLIST = '2804:1b3::/32';
      asAdmin();
      const inside = (await proxy(makeRequest('/admin', { adminAccessToken: 't' }, '2804:1b3:aa:bb::7'))) as unknown as { kind: string };
      const outside = (await proxy(makeRequest('/admin', { adminAccessToken: 't' }, '2804:1b4::7'))) as unknown as { status: number };
      expect(inside.kind).toBe('next');
      expect(outside.status).toBe(404);
    });

    it('denies every admin/dev-tool route when ADMIN_IP_ALLOWLIST is unset, regardless of session', async () => {
      delete process.env.ADMIN_IP_ALLOWLIST;
      asAdmin();
      const res = (await proxy(makeRequest('/admin', { adminAccessToken: 't' }, ALLOWED_IP))) as unknown as { status: number };
      expect(res.status).toBe(404);
    });
  });

  describe('realm isolation', () => {
    it('admin session on storefront guarded route (/perfil) is invisible to storefront and redirects to /login', async () => {
      asAdmin();
      const res = (await proxy(makeRequest('/perfil', { adminAccessToken: 't' }))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(new URL(res.url).pathname).toBe('/login');
    });
  });

  describe('remote preview gate', () => {
    it('does not affect any route when disabled (default)', async () => {
      const res = (await proxy(makeRequest('/produtos'))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
      expect(verifyRemotePreviewToken).not.toHaveBeenCalled();
    });

    it.each(['/produtos', '/admin', '/design-editor'])(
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

    it('serves /remote-preview before launch to a non-allowlisted visitor (no redirect loop with /em-breve)', async () => {
      isRemotePreviewEnabled.mockReturnValue(true);
      isStoreLaunched.mockResolvedValue(false);
      const res = (await proxy(makeRequest('/remote-preview', {}, DISALLOWED_IP))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });
  });

  describe('pre-launch gating', () => {
    it('redirects unauthenticated visitor to /em-breve before launch', async () => {
      isStoreLaunched.mockResolvedValue(false);
      const res = (await proxy(makeRequest('/', {}, DISALLOWED_IP))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toBe('https://example.com/em-breve');
    });

    it('redirects visitor on sub-route like /produtos to /em-breve before launch', async () => {
      isStoreLaunched.mockResolvedValue(false);
      const res = (await proxy(makeRequest('/produtos', {}, DISALLOWED_IP))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toBe('https://example.com/em-breve');
    });

    it('allows unauthenticated visitor to view /em-breve without redirecting', async () => {
      isStoreLaunched.mockResolvedValue(false);
      const res = (await proxy(makeRequest('/em-breve', {}, DISALLOWED_IP))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('allows visitor from allowlisted admin IP through to storefront before launch', async () => {
      isStoreLaunched.mockResolvedValue(false);
      const res = (await proxy(makeRequest('/', {}, ALLOWED_IP))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('allows authenticated admin through to storefront from non-allowlisted IP before launch', async () => {
      isStoreLaunched.mockResolvedValue(false);
      verifyAccessToken.mockImplementation((token: string, opts?: { audience?: string }) => {
        if (opts?.audience === 'admin' && token === 'admin-jwt') {
          return Promise.resolve({ userId: 'admin-1', role: 'ADMIN' });
        }
        return Promise.resolve(null);
      });

      const res = (await proxy(
        makeRequest('/', { adminAccessToken: 'admin-jwt' }, DISALLOWED_IP),
      )) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });

    it('redirects non-admin authenticated customer to /em-breve before launch', async () => {
      isStoreLaunched.mockResolvedValue(false);
      verifyAccessToken.mockImplementation((token: string, opts?: { audience?: string }) => {
        if (opts?.audience === 'storefront' && token === 'customer-jwt') {
          return Promise.resolve({ userId: 'cust-1', role: 'CUSTOMER' });
        }
        return Promise.resolve(null);
      });

      const res = (await proxy(
        makeRequest('/', { accessToken: 'customer-jwt' }, DISALLOWED_IP),
      )) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toBe('https://example.com/em-breve');
    });

    it('redirects /em-breve to / when store is launched', async () => {
      isStoreLaunched.mockResolvedValue(true);
      const res = (await proxy(makeRequest('/em-breve', {}, DISALLOWED_IP))) as unknown as { kind: string; url: string };
      expect(res.kind).toBe('redirect');
      expect(res.url).toBe('https://example.com/');
    });
  });

  describe('health endpoint exemptions', () => {
    it.each(['/api/health/live', '/api/health/ready'])(
      'lets %s pass through without auth, coming-soon, or remote-preview gates',
      async (path) => {
        isStoreLaunched.mockResolvedValue(false);
        isRemotePreviewEnabled.mockReturnValue(true);

        const res = (await proxy(makeRequest(path, {}, DISALLOWED_IP))) as unknown as { kind: string };
        expect(res.kind).toBe('next');
        expect(verifyAccessToken).not.toHaveBeenCalled();
        expect(verifyRemotePreviewToken).not.toHaveBeenCalled();
        expect(isStoreLaunched).not.toHaveBeenCalled();
      },
    );

    it('keeps static assets out of the proxy config.matcher but covers /api/* (edge-origin-lock)', () => {
      const [pattern] = config.matcher;
      const matches = (path: string) => new RegExp(`^${pattern}$`).test(path);
      expect(matches('/api/orders')).toBe(true);
      expect(matches('/api/admin/products')).toBe(true);
      expect(matches('/api/health/live')).toBe(true);
      expect(matches('/produtos')).toBe(true);
      expect(matches('/_next/static/chunks/app.js')).toBe(false);
      expect(matches('/_next/image')).toBe(false);
      expect(matches('/favicon.ico')).toBe(false);
    });
  });

  describe('edge origin lock (X-Origin-Verify)', () => {
    it.each(['staging', 'production'] as const)(
      'returns 403 in %s when X-Origin-Verify is missing or wrong',
      async (tier) => {
        process.env.APP_ENV = tier;

        const missing = (await proxy(
          makeRequest('/produtos', {}, DISALLOWED_IP, { 'x-origin-verify': null }),
        )) as unknown as { status: number };
        expect(missing.status).toBe(403);

        const wrong = (await proxy(
          makeRequest('/produtos', {}, DISALLOWED_IP, { 'x-origin-verify': 'wrong-secret' }),
        )) as unknown as { status: number };
        expect(wrong.status).toBe(403);
      },
    );

    it.each(['staging', 'production'] as const)(
      'allows requests in %s when X-Origin-Verify matches ORIGIN_VERIFY_SECRET',
      async (tier) => {
        process.env.APP_ENV = tier;
        const res = (await proxy(makeRequest('/produtos', {}, DISALLOWED_IP))) as unknown as { kind: string };
        expect(res.kind).toBe('next');
      },
    );

    it.each(['/api/health/live', '/api/health/ready', '/api/cron/nfe-reconcile', '/api/cron/shipment-reconcile'])(
      'exempts %s even without X-Origin-Verify',
      async (path) => {
        const res = (await proxy(
          makeRequest(path, {}, DISALLOWED_IP, { 'x-origin-verify': null }),
        )) as unknown as { kind: string };
        expect(res.kind).toBe('next');
      },
    );

    describe('API routes (fix-api-origin-lock)', () => {
      it.each(['staging', 'production'] as const)(
        'returns 403 in %s for an /api request without a valid X-Origin-Verify',
        async (tier) => {
          process.env.APP_ENV = tier;
          for (const header of [null, 'wrong-secret']) {
            const res = (await proxy(
              makeRequest('/api/orders', {}, ALLOWED_IP, { 'x-origin-verify': header }),
            )) as unknown as { status: number };
            expect(res.status).toBe(403);
          }
        },
      );

      it('does not let a loopback-allowlisted admin IP bypass the lock on a direct /api call', async () => {
        process.env.APP_ENV = 'production';
        process.env.ADMIN_IP_ALLOWLIST = '127.0.0.1';
        const res = (await proxy(
          makeRequest('/api/admin/products', {}, '127.0.0.1', { 'x-origin-verify': null }),
        )) as unknown as { status: number };
        expect(res.status).toBe(403);
      });

      it('passes a verified /api request straight through without session, launch or product logic', async () => {
        process.env.APP_ENV = 'production';
        isStoreLaunched.mockResolvedValue(false);
        isRemotePreviewEnabled.mockReturnValue(true);
        const originalFetch = global.fetch;
        const fetchMock = jest.fn();
        global.fetch = fetchMock as unknown as typeof fetch;
        try {
          const res = (await proxy(
            makeRequest('/api/orders', { accessToken: 'tok', refreshToken: 'ref' }, DISALLOWED_IP),
          )) as unknown as { kind: string };
          expect(res.kind).toBe('next');
          expect(verifyAccessToken).not.toHaveBeenCalled();
          expect(isStoreLaunched).not.toHaveBeenCalled();
          expect(verifyRemotePreviewToken).not.toHaveBeenCalled();
          expect(fetchMock).not.toHaveBeenCalled();
        } finally {
          global.fetch = originalFetch;
        }
      });

      it('still exempts /api/cron/* and /api/health/* without the header in production', async () => {
        process.env.APP_ENV = 'production';
        for (const path of ['/api/cron/nfe-reconcile', '/api/health/ready']) {
          const res = (await proxy(
            makeRequest(path, {}, DISALLOWED_IP, { 'x-origin-verify': null }),
          )) as unknown as { kind: string };
          expect(res.kind).toBe('next');
        }
      });

      it.each(['dev', 'test'] as const)('does not require the header on /api in %s', async (tier) => {
        process.env.APP_ENV = tier;
        const res = (await proxy(
          makeRequest('/api/orders', {}, DISALLOWED_IP, { 'x-origin-verify': null }),
        )) as unknown as { kind: string };
        expect(res.kind).toBe('next');
      });
    });

    describe("proxy's own internal fetches forward X-Origin-Verify", () => {
      const originalFetch = global.fetch;
      afterEach(() => {
        global.fetch = originalFetch;
      });

      it('lookupProduct (/produtos/<id>) calls /api/products with the header', async () => {
        process.env.APP_ENV = 'production';
        const fetchMock = jest.fn().mockResolvedValue({ status: 404, ok: false });
        global.fetch = fetchMock as unknown as typeof fetch;
        await proxy(makeRequest('/produtos/11111111-1111-4111-8111-111111111111'));
        const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/products/'));
        expect(call).toBeDefined();
        expect(new Headers(call?.[1]?.headers).get('x-origin-verify')).toBe(ORIGIN_SECRET);
      });

      it('renderProductNotFound calls the not-found page with the header', async () => {
        process.env.APP_ENV = 'production';
        const fetchMock = jest
          .fn()
          .mockResolvedValueOnce({ status: 404, ok: false })
          .mockResolvedValue({ ok: true, text: async () => '<html>404</html>' });
        global.fetch = fetchMock as unknown as typeof fetch;
        await proxy(makeRequest('/produtos/11111111-1111-4111-8111-111111111111'));
        const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/produtos/nao-encontrado'));
        expect(call).toBeDefined();
        expect(new Headers(call?.[1]?.headers).get('x-origin-verify')).toBe(ORIGIN_SECRET);
      });

      it('silentRefresh calls the refresh endpoint with the header', async () => {
        process.env.APP_ENV = 'production';
        verifyAccessToken.mockResolvedValue(null);
        const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 401 });
        global.fetch = fetchMock as unknown as typeof fetch;
        await proxy(makeRequest('/carrinho', { refreshToken: 'ref' }));
        const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/auth/refresh'));
        expect(call).toBeDefined();
        expect(new Headers(call?.[1]?.headers).get('x-origin-verify')).toBe(ORIGIN_SECRET);
      });
    });

    it.each(['dev', 'test'] as const)(
      'skips X-Origin-Verify in %s',
      async (tier) => {
        process.env.APP_ENV = tier;
        const res = (await proxy(
          makeRequest('/produtos', {}, DISALLOWED_IP, { 'x-origin-verify': null }),
        )) as unknown as { kind: string };
        expect(res.kind).toBe('next');
      },
    );
  });

  describe('staging X-Robots-Tag', () => {
    it('sets X-Robots-Tag: noindex, nofollow, noarchive when APP_ENV=staging', async () => {
      process.env.APP_ENV = 'staging';
      const res = (await proxy(makeRequest('/produtos', {}, DISALLOWED_IP))) as unknown as NextRes;
      expect(res.headers.set).toHaveBeenCalledWith('X-Robots-Tag', 'noindex, nofollow, noarchive');
    });

    it('does not set X-Robots-Tag when APP_ENV=production', async () => {
      process.env.APP_ENV = 'production';
      const res = (await proxy(makeRequest('/produtos', {}, DISALLOWED_IP))) as unknown as NextRes;
      expect(res.headers.set).not.toHaveBeenCalledWith('X-Robots-Tag', expect.anything());
    });
  });

  describe('Sentry monitoring tunnel pass-through', () => {
    it('lets /monitoring pass untouched (even pre-launch with session cookies) once origin-verify passes', async () => {
      process.env.APP_ENV = 'production';
      isStoreLaunched.mockResolvedValue(false);

      const res = (await proxy(
        makeRequest('/monitoring', { accessToken: 'tok', refreshToken: 'ref' }, DISALLOWED_IP),
      )) as unknown as NextRes;

      expect(res.kind).toBe('next');
      expect(verifyAccessToken).not.toHaveBeenCalled();
      expect(isStoreLaunched).not.toHaveBeenCalled();
      expect(res.headers.set).not.toHaveBeenCalled();
    });

    it('still blocks /monitoring without valid X-Origin-Verify in staging/production', async () => {
      process.env.APP_ENV = 'production';

      const res = (await proxy(
        makeRequest('/monitoring', {}, DISALLOWED_IP, { 'x-origin-verify': null }),
      )) as unknown as { kind: string; status: number };

      expect(res.kind).toBe('response');
      expect(res.status).toBe(403);
    });
  });

  describe('internal Next.js image optimizer subrequests & runtime /media/* rewrite', () => {
    const ORIGINAL_MEDIA_ORIGIN = process.env.MEDIA_ORIGIN_URL;
    const HASH_MEDIA_PATH = `/media/${'a'.repeat(64)}.webp`;

    afterEach(() => {
      if (ORIGINAL_MEDIA_ORIGIN === undefined) delete process.env.MEDIA_ORIGIN_URL;
      else process.env.MEDIA_ORIGIN_URL = ORIGINAL_MEDIA_ORIGIN;
    });

    it.each([
      '/images/hero_desejo_desktop.webp',
      '/illustrations/snakes_v1.png',
      '/brand/icon-192.png',
    ])(
      'allows internal GET MockedRequest (empty or next-server local forwarding headers) for %s without X-Origin-Verify or admin IP in production',
      async (path) => {
        process.env.APP_ENV = 'production';
        delete process.env.ADMIN_IP_ALLOWLIST;
        isStoreLaunched.mockResolvedValue(false);
        isRemotePreviewEnabled.mockReturnValue(true);

        const bareRes = (await proxy(makeInternalImageRequest(path))) as unknown as { kind: string };
        expect(bareRes.kind).toBe('next');

        const nextServerRes = (await proxy(
          makeInternalImageRequest(path, {
            'x-forwarded-for': '127.0.0.1',
            'x-forwarded-host': '127.0.0.1:3000',
            'x-forwarded-port': '3000',
            'x-forwarded-proto': 'http',
          }),
        )) as unknown as { kind: string };
        expect(nextServerRes.kind).toBe('next');
      },
    );

    it.each([
      ['host', 'lojaessenciacosmica.com.br'],
      ['x-forwarded-proto', 'https'],
      ['cf-connecting-ip', '203.0.113.10'],
      ['x-railway-request-id', 'req-123'],
      ['user-agent', 'curl/8.0'],
      ['accept', 'image/webp,*/*'],
      ['cookie', 'session=abc'],
      ['x-origin-verify', 'wrong-secret'],
    ])(
      'still refuses /images/hero_desejo_desktop.webp with 403 when %s header is present without valid X-Origin-Verify',
      async (headerName, headerValue) => {
        process.env.APP_ENV = 'production';
        const res = (await proxy(
          makeInternalImageRequest('/images/hero_desejo_desktop.webp', { [headerName]: headerValue }),
        )) as unknown as { status: number };
        expect(res.status).toBe(403);
      },
    );

    it('refuses external Railway/Cloudflare requests with x-forwarded-for + host/x-railway-request-id when X-Origin-Verify is absent', async () => {
      process.env.APP_ENV = 'production';
      const res = (await proxy(
        makeInternalImageRequest('/images/hero_desejo_desktop.webp', {
          host: 'app-prod.up.railway.app',
          'x-forwarded-for': '203.0.113.10',
          'x-forwarded-proto': 'https',
          'x-railway-request-id': 'req-rail-123',
        }),
      )) as unknown as { status: number };
      expect(res.status).toBe(403);
    });

    it('still refuses non-GET headerless requests to /images/* with 403', async () => {
      process.env.APP_ENV = 'production';
      const res = (await proxy(
        makeInternalImageRequest('/images/hero_desejo_desktop.webp', undefined, 'POST'),
      )) as unknown as { status: number };
      expect(res.status).toBe(403);
    });

    it('never bypasses Edge Origin Lock for non-public-image routes even without headers', async () => {
      process.env.APP_ENV = 'production';
      for (const path of ['/api/orders', '/admin', '/produtos', HASH_MEDIA_PATH]) {
        const res = (await proxy(makeInternalImageRequest(path))) as unknown as { status: number };
        expect(res.status).toBe(403);
      }
    });

    it.each(['staging', 'production'] as const)(
      'rewrites verified %s /media/<sha256>.<ext> requests to runtime MEDIA_ORIGIN_URL',
      async (tier) => {
        process.env.APP_ENV = tier;
        process.env.MEDIA_ORIGIN_URL = 'https://media.lojaessenciacosmica.com.br';

        const res = (await proxy(makeRequest(HASH_MEDIA_PATH))) as unknown as { kind: string; url?: string };
        expect(res.kind).toBe('rewrite');
        expect(res.url).toBe(`https://media.lojaessenciacosmica.com.br${HASH_MEDIA_PATH}`);
      },
    );

    it('forwards only content-negotiation and cache headers to the media origin', async () => {
      process.env.APP_ENV = 'production';
      process.env.MEDIA_ORIGIN_URL = 'https://media.lojaessenciacosmica.com.br';

      const res = (await proxy(
        makeRequest(HASH_MEDIA_PATH, { session: 'secret' }, ALLOWED_IP, {
          accept: 'image/avif,image/webp',
          'if-none-match': '"etag"',
          'cdn-loop': 'cloudflare',
          'cf-ray': 'abc',
        }),
      )) as unknown as NextRes;

      const forwarded = res.init?.request?.headers;
      expect(forwarded).toBeDefined();
      expect([...forwarded!.keys()].sort()).toEqual(['accept', 'if-none-match']);
    });

    it('keeps /media/* behind Edge Origin Lock when X-Origin-Verify is missing', async () => {
      process.env.APP_ENV = 'production';
      process.env.MEDIA_ORIGIN_URL = 'https://media.lojaessenciacosmica.com.br';

      const res = (await proxy(
        makeRequest(HASH_MEDIA_PATH, {}, DISALLOWED_IP, { 'x-origin-verify': null }),
      )) as unknown as { status: number };
      expect(res.status).toBe(403);
    });

    it('falls through to NextResponse.next when MEDIA_ORIGIN_URL is unset in production', async () => {
      process.env.APP_ENV = 'production';
      delete process.env.MEDIA_ORIGIN_URL;

      const res = (await proxy(makeRequest(HASH_MEDIA_PATH))) as unknown as { kind: string };
      expect(res.kind).toBe('next');
    });
  });

  describe('plain-HTTP loopback self-fetches (fix-admin-proxy-refresh-and-otp-autofill)', () => {
    const originalFetch = global.fetch;
    const originalPort = process.env.PORT;

    afterEach(() => {
      global.fetch = originalFetch;
      if (originalPort === undefined) {
        delete process.env.PORT;
      } else {
        process.env.PORT = originalPort;
      }
    });

    it('uses http://127.0.0.1:<PORT> for storefront silentRefresh even when request.url is https:// and forwards Host, Cookie, client IP, and X-Origin-Verify', async () => {
      process.env.PORT = '4123';
      verifyAccessToken.mockImplementation(async (token: string) => (token === 'fresh' ? { role: 'CUSTOMER' } : null));
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { getSetCookie: () => ['accessToken=fresh; Path=/; HttpOnly', 'refreshToken=r2; Path=/; HttpOnly'] },
      });
      global.fetch = fetchMock as unknown as typeof fetch;

      const res = (await proxy(
        makeRequest('/perfil', { refreshToken: 'r1' }, '200.10.20.30', {
          host: 'lojaessenciacosmica.com.br',
          'user-agent': 'Mozilla/5.0 TestBrowser',
        }),
      )) as unknown as NextRes;

      expect(res.kind).toBe('next');
      expect(fetchMock).toHaveBeenCalledWith(
        'http://127.0.0.1:4123/api/auth/refresh',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Cookie: 'refreshToken=r1',
            host: 'lojaessenciacosmica.com.br',
            'user-agent': 'Mozilla/5.0 TestBrowser',
            'x-forwarded-for': '200.10.20.30',
            'cf-connecting-ip': '200.10.20.30',
            'x-origin-verify': ORIGIN_SECRET,
          }),
        }),
      );
    });

    it('uses http://127.0.0.1:<PORT> for admin silentRefresh when request.url is https://', async () => {
      process.env.PORT = '4123';
      verifyAccessToken.mockImplementation(async (token: string, opts?: { audience?: string }) =>
        token === 'freshAdmin' && opts?.audience === 'admin' ? { role: 'ADMIN' } : null,
      );
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: {
          getSetCookie: () => [
            'adminAccessToken=freshAdmin; Path=/; HttpOnly; SameSite=Strict',
            'adminRefreshToken=ar2; Path=/; HttpOnly; SameSite=Strict',
          ],
        },
      });
      global.fetch = fetchMock as unknown as typeof fetch;

      const res = (await proxy(
        makeRequest('/admin', { adminRefreshToken: 'ar1' }, ALLOWED_IP, { host: 'lojaessenciacosmica.com.br' }),
      )) as unknown as NextRes;

      expect(res.kind).toBe('next');
      expect(fetchMock).toHaveBeenCalledWith(
        'http://127.0.0.1:4123/api/admin/auth/refresh',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Cookie: 'adminRefreshToken=ar1',
            host: 'lojaessenciacosmica.com.br',
            'x-forwarded-for': ALLOWED_IP,
            'cf-connecting-ip': ALLOWED_IP,
            'x-origin-verify': ORIGIN_SECRET,
          }),
        }),
      );
    });

    it('uses http://127.0.0.1:<PORT> and forwards Host + X-Origin-Verify for lookupProduct and renderProductNotFound', async () => {
      process.env.PORT = '4123';
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce({ status: 404 })
        .mockResolvedValueOnce({ ok: true, text: async () => '<html>404</html>' });
      global.fetch = fetchMock as unknown as typeof fetch;

      const res = (await proxy(
        makeRequest('/produtos/ghost', {}, ALLOWED_IP, { host: 'lojaessenciacosmica.com.br' }),
      )) as unknown as { kind: string; status: number };

      expect(res.status).toBe(404);
      expect(fetchMock.mock.calls[0]![0]).toBe('http://127.0.0.1:4123/api/products/ghost');
      expect(fetchMock.mock.calls[0]![1]).toMatchObject({
        headers: expect.objectContaining({
          host: 'lojaessenciacosmica.com.br',
          'x-origin-verify': ORIGIN_SECRET,
        }),
      });
      expect(fetchMock.mock.calls[1]![0]).toBe('http://127.0.0.1:4123/produtos/nao-encontrado');
      expect(fetchMock.mock.calls[1]![1]).toMatchObject({
        headers: expect.objectContaining({
          host: 'lojaessenciacosmica.com.br',
          'x-origin-verify': ORIGIN_SECRET,
          'x-product-not-found-render': '1',
        }),
      });
    });
  });

  describe('dev-only ADMIN_IP_ALLOWLIST refusal diagnostic log', () => {
    it('logs the observed client IP in APP_ENV=dev when /admin is refused, and stays silent in production', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        process.env.APP_ENV = 'dev';
        delete process.env.ORIGIN_VERIFY_SECRET;
        process.env.ADMIN_IP_ALLOWLIST = '127.0.0.1';

        const devRes = (await proxy(makeRequest('/admin/api-docs', {}, '172.18.0.1'))) as unknown as { status: number };
        expect(devRes.status).toBe(404);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('172.18.0.1'));
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('ADMIN_IP_ALLOWLIST'));

        warnSpy.mockClear();
        process.env.APP_ENV = 'production';
        process.env.ORIGIN_VERIFY_SECRET = ORIGIN_SECRET;

        const prodRes = (await proxy(makeRequest('/admin/api-docs', {}, DISALLOWED_IP))) as unknown as { status: number };
        expect(prodRes.status).toBe(404);
        expect(warnSpy).not.toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }
    });
  });
});
