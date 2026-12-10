/**
 * `enforce-profile-completeness` — the Google callback route redirects to
 * `/completar-perfil` whenever the signed-in account's profile is incomplete
 * (brand-new registration or a returning incomplete sign-in), and only takes
 * the normal `/` destination once the profile is complete.
 *
 * `next/server`'s real `NextRequest`/`NextResponse` don't construct cleanly
 * under this project's jsdom unit-test globals (see proxy.spec.ts), so both
 * are lightly faked here the same way proxy.spec.ts does.
 */

const STATE = 'state-nonce-123';
const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

const mockGoogleLoginOrRegister = jest.fn();
jest.mock('@/services/auth.service', () => ({
  AuthService: {
    googleLoginOrRegister: (...args: unknown[]) => mockGoogleLoginOrRegister(...args),
  },
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    headers: { get: (key: string) => string | null };
    private location?: string;
    constructor(_body?: unknown, init?: { status?: number }) {
      this.status = init?.status ?? 200;
      this.headers = { get: (key: string) => (key.toLowerCase() === 'location' ? this.location ?? null : null) };
    }
    static redirect(url: URL | string) {
      const r = new MockNextResponse(undefined, { status: 307 });
      r.location = String(url);
      return r;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import { AuthenticationError } from '@/lib/errors';
import { GET } from './route';

function makeRequest(
  code: string | null = 'auth-code-123',
  extra: Record<string, string> = { state: STATE },
  headersMap: Record<string, string> = {},
) {
  const search = new URLSearchParams({ ...(code ? { code } : {}), ...extra });
  const lower = Object.fromEntries(Object.entries(headersMap).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    nextUrl: { searchParams: search },
    url: `http://localhost/api/auth/google/callback?${search}`,
    headers: { get: (k: string) => lower[k.toLowerCase()] ?? null },
  } as unknown as Parameters<typeof GET>[0];
}

/** The browser that started the round trip holds this state cookie (google-sign-in-feedback D2). */
function holdStateCookie(value: string | null = STATE, returnTo: string | null = null) {
  mockCookieStore.get.mockImplementation((name: string) => {
    if (name === 'googleOAuthState' && value) return { value };
    if (name === 'googleOAuthReturnTo' && returnTo) return { value: returnTo };
    return undefined;
  });
}

describe('GET /api/auth/google/callback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    holdStateCookie();
    (process.env as Record<string, string>).GOOGLE_CLIENT_ID = 'test-client-id';
    (process.env as Record<string, string>).GOOGLE_CLIENT_SECRET = 'test-client-secret';

    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'google-access-token' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ email: 'buyer@test.com', name: 'Buyer', verified_email: true }) }) as unknown as typeof fetch;
  });

  it('redirects a brand-new Google user to /completar-perfil', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({
      accessToken: 'at', refreshToken: 'rt', isNewUser: true, isProfileComplete: false,
    });

    const res = (await GET(makeRequest())) as unknown as { headers: { get: (k: string) => string | null } };
    expect(res.headers.get('location')).toContain('/completar-perfil');
  });

  it('redirects a returning Google user with an incomplete profile to /completar-perfil', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({
      accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: false,
    });

    const res = (await GET(makeRequest())) as unknown as { headers: { get: (k: string) => string | null } };
    expect(res.headers.get('location')).toContain('/completar-perfil');
  });


  it('sets the session cookies regardless of the completeness redirect target', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({
      accessToken: 'at', refreshToken: 'rt', isNewUser: true, isProfileComplete: false,
    });

    await GET(makeRequest());
    // SameSite=Lax: the browser must send them on the redirect chain that started at Google (google-login-session-handoff D1).
    expect(mockCookieStore.set).toHaveBeenCalledWith('accessToken', 'at', expect.objectContaining({ httpOnly: true, sameSite: 'lax' }));
    expect(mockCookieStore.set).toHaveBeenCalledWith('refreshToken', 'rt', expect.objectContaining({ httpOnly: true, sameSite: 'lax' }));
  });

  it('exchanges the code with the redirect_uri built from the configured public app URL', async () => {
    const original = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'https://essencia.example';
    mockGoogleLoginOrRegister.mockResolvedValue({
      accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true,
    });
    try {
      await GET(makeRequest());
    } finally {
      process.env.NEXT_PUBLIC_APP_URL = original;
    }
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect((init.body as URLSearchParams).get('redirect_uri')).toBe('https://essencia.example/api/auth/google/callback');
  });

  // Behind a proxy (the dev:remote ngrok tunnel; CloudFront in production) a Route Handler's
  // req.url carries the server's own host (https://localhost:3000 under next dev), so every
  // redirect built on it sent the phone to localhost after Google. They must use the public URL.
  describe('redirects land on the public app URL, not on req.url\'s host', () => {
    const original = process.env.NEXT_PUBLIC_APP_URL;
    beforeEach(() => {
      process.env.NEXT_PUBLIC_APP_URL = 'https://my-app.ngrok-free.dev';
    });
    afterEach(() => {
      process.env.NEXT_PUBLIC_APP_URL = original;
    });

    it('on success', async () => {
      mockGoogleLoginOrRegister.mockResolvedValue({
        accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true,
      });
      const res = (await GET(makeRequest())) as unknown as { headers: { get: (k: string) => string | null } };
      expect(res.headers.get('location')).toBe('https://my-app.ngrok-free.dev/');
    });

    it('on a state mismatch', async () => {
      holdStateCookie('other-state');
      const res = (await GET(makeRequest())) as unknown as { headers: { get: (k: string) => string | null } };
      expect(new URL(res.headers.get('location')!).origin).toBe('https://my-app.ngrok-free.dev');
    });
  });
});

describe('GET /api/auth/google/callback — response contract (environment-tiers D5)', () => {
  type Res = { headers: { get: (k: string) => string | null } };

  beforeEach(() => {
    jest.clearAllMocks();
    holdStateCookie();
    delete process.env.MOCK_GOOGLE_AUTH;
    mockGoogleLoginOrRegister.mockResolvedValue({
      accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true,
    });
  });

  function respondWith(token: unknown, userInfo: unknown) {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => token })
      .mockResolvedValueOnce({ ok: true, json: async () => userInfo }) as unknown as typeof fetch;
  }

  it('a token response without access_token fails before any userinfo call and logs no tokens', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    respondWith({ token_type: 'Bearer', id_token: 'secret-id-value' }, { email: 'buyer@test.com' });

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();

    const loggedText = errorSpy.mock.calls.flat().map((arg) => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' ');
    expect(loggedText).not.toContain('secret-id-value');
    expect(loggedText).not.toContain('buyer@test.com');
    errorSpy.mockRestore();
  });

  it('a userinfo response whose email is not a string fails loudly', async () => {
    respondWith({ access_token: 'google-access-token' }, { email: 42 });

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_USER_FETCH_FAILED');
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
  });

  it('redirects to GOOGLE_AUTH_FAILED and does not call googleLoginOrRegister when verified_email is false', async () => {
    respondWith({ access_token: 'google-access-token' }, { email: 'buyer@test.com', name: 'Buyer', verified_email: false });

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('redirects to GOOGLE_AUTH_FAILED and does not call googleLoginOrRegister when verified_email is missing', async () => {
    respondWith({ access_token: 'google-access-token' }, { email: 'buyer@test.com', name: 'Buyer' });

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('redirects to GOOGLE_AUTH_FAILED and sets no cookie when googleLoginOrRegister rejects an admin account, logging without personal values', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    respondWith({ access_token: 'google-access-token' }, { email: 'admin@test.com', name: 'Admin', verified_email: true });
    mockGoogleLoginOrRegister.mockRejectedValueOnce(new AuthenticationError('Acesso não permitido', 'GOOGLE_AUTH_FAILED'));

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
    expect(mockCookieStore.set).not.toHaveBeenCalled();

    const loggedText = errorSpy.mock.calls.flat().map((arg) => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' ');
    expect(loggedText).not.toContain('google-access-token');
    expect(loggedText).not.toContain('admin@test.com');
    errorSpy.mockRestore();
  });

  describe('MOCK_GOOGLE_AUTH goes through the same userinfo contract', () => {
    function mockRequest(params: Record<string, string>, headersMap: Record<string, string> = {}) {
      const search = new URLSearchParams({ code: 'mock-code', state: STATE, ...params });
      const lower = Object.fromEntries(Object.entries(headersMap).map(([k, v]) => [k.toLowerCase(), v]));
      return {
        nextUrl: { searchParams: search },
        url: `http://localhost/api/auth/google/callback?${search}`,
        headers: { get: (k: string) => lower[k.toLowerCase()] ?? null },
      } as unknown as Parameters<typeof GET>[0];
    }

    beforeEach(() => {
      process.env.MOCK_GOOGLE_AUTH = '1';
      global.fetch = jest.fn() as unknown as typeof fetch;
    });

    afterEach(() => {
      delete process.env.MOCK_GOOGLE_AUTH;
    });

    it('a well-formed mock identity signs in without any network call', async () => {
      await GET(mockRequest({ mock_email: 'buyer@test.com', mock_name: 'Buyer' }));

      expect(mockGoogleLoginOrRegister).toHaveBeenCalledWith('buyer@test.com', 'Buyer', {
        ipAddress: '127.0.0.1',
        userAgent: null,
      });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('forwards client IP and user-agent metadata to AuthService.googleLoginOrRegister', async () => {
      await GET(
        mockRequest(
          { mock_email: 'buyer@test.com', mock_name: 'Buyer' },
          { 'x-forwarded-for': '198.51.100.22', 'user-agent': 'Safari/17.0' },
        ),
      );

      expect(mockGoogleLoginOrRegister).toHaveBeenCalledWith('buyer@test.com', 'Buyer', {
        ipAddress: '198.51.100.22',
        userAgent: 'Safari/17.0',
      });
    });

    it('a mock identity without an email is rejected like a malformed real one', async () => {
      const res = (await GET(mockRequest({ mock_name: 'Buyer' }))) as unknown as Res;

      expect(res.headers.get('location')).toContain('error=GOOGLE_USER_FETCH_FAILED');
      expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
    });

    it('a mock identity with mock_verified "false" is rejected with GOOGLE_AUTH_FAILED', async () => {
      const res = (await GET(mockRequest({ mock_email: 'buyer@test.com', mock_name: 'Buyer', mock_verified: 'false' }))) as unknown as Res;

      expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
      expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
    });
  });
});

describe('GET /api/auth/google/callback — state and outcome feedback (google-sign-in-feedback)', () => {
  type Res = { headers: { get: (k: string) => string | null } };
  const locationOf = async (req: Parameters<typeof GET>[0]) =>
    new URL(((await GET(req)) as unknown as Res).headers.get('location')!);

  beforeEach(() => {
    jest.clearAllMocks();
    holdStateCookie();
    delete process.env.MOCK_GOOGLE_AUTH;
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'google-access-token' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ email: 'buyer@test.com', name: 'Buyer', verified_email: true }) }) as unknown as typeof fetch;
  });

  it.each([
    ['a missing state', { }, STATE],
    ['a mismatched state', { state: 'forged' }, STATE],
    ['no state cookie', { state: STATE }, null],
  ])('%s is refused before the code is exchanged', async (_label, extra, cookie) => {
    holdStateCookie(cookie);
    const location = await locationOf(makeRequest('auth-code-123', extra));

    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('error')).toBe('GOOGLE_STATE_MISMATCH');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
  });

  it('a cancel on Google shows the cancelled message', async () => {
    const location = await locationOf(makeRequest(null, { error: 'access_denied', state: STATE }));
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('error')).toBe('GOOGLE_CANCELLED');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('a new account lands on /completar-perfil with no notice', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: true, isProfileComplete: false });
    const location = await locationOf(makeRequest());
    expect(location.pathname).toBe('/completar-perfil');
    expect(location.search).toBe('');
  });

  it('a returning incomplete profile lands on /completar-perfil with no notice', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: false });
    const location = await locationOf(makeRequest());
    expect(location.pathname).toBe('/completar-perfil');
    expect(location.search).toBe('');
  });

  it('a returning complete profile lands on / with no notice', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true });
    const location = await locationOf(makeRequest());
    expect(location.pathname).toBe('/');
    expect(location.search).toBe('');
  });

  it('the state and returnTo cookies are deleted whatever the outcome', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true });
    await GET(makeRequest());
    await GET(makeRequest('auth-code-123', { state: 'forged' }));
    await GET(makeRequest(null, { error: 'access_denied', state: STATE }));
    const deleted = mockCookieStore.delete.mock.calls.map((call) => call[0]);
    expect(deleted.filter((c) => c.name === 'googleOAuthState')).toHaveLength(3);
    expect(deleted.filter((c) => c.name === 'googleOAuthReturnTo')).toHaveLength(3);
    for (const cookie of deleted) expect(cookie).toMatchObject({ path: '/api/auth/google' });
  });

  describe('returnTo (auth "Login returns to the page that required it")', () => {
    it('a complete profile lands on the page that asked for the login', async () => {
      holdStateCookie(STATE, '/perfil/pedidos/order-1');
      mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true });
      const location = await locationOf(makeRequest());
      expect(location.pathname).toBe('/perfil/pedidos/order-1');
    });

    it('an incomplete profile goes through /completar-perfil, carrying the destination on', async () => {
      holdStateCookie(STATE, '/perfil/pedidos/order-1');
      mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: true, isProfileComplete: false });
      const location = await locationOf(makeRequest());
      expect(location.pathname).toBe('/completar-perfil');
      expect(location.searchParams.get('returnTo')).toBe('/perfil/pedidos/order-1');
    });

    it('a failed or cancelled sign-in keeps the destination on the login page it returns to', async () => {
      holdStateCookie(STATE, '/perfil/pedidos/order-1');
      const location = await locationOf(makeRequest(null, { error: 'access_denied', state: STATE }));
      expect(location.pathname).toBe('/login');
      expect(location.searchParams.get('error')).toBe('GOOGLE_CANCELLED');
      expect(location.searchParams.get('returnTo')).toBe('/perfil/pedidos/order-1');
    });

    it('a foreign value in the cookie is ignored', async () => {
      holdStateCookie(STATE, '//evil.test/');
      mockGoogleLoginOrRegister.mockResolvedValue({ accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true });
      const location = await locationOf(makeRequest());
      expect(location.origin).toBe(new URL(process.env.NEXT_PUBLIC_APP_URL!).origin);
      expect(location.pathname).toBe('/');
    });
  });
});
