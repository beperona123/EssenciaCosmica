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

const mockCookieStore = { set: jest.fn() };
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

import { GET } from './route';

function makeRequest(code: string | null = 'auth-code-123') {
  const url = `http://localhost/api/auth/google/callback${code ? `?code=${code}` : ''}`;
  return {
    nextUrl: { searchParams: new URLSearchParams(code ? { code } : {}) },
    url,
  } as unknown as Parameters<typeof GET>[0];
}

describe('GET /api/auth/google/callback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (process.env as Record<string, string>).GOOGLE_CLIENT_ID = 'test-client-id';
    (process.env as Record<string, string>).GOOGLE_CLIENT_SECRET = 'test-client-secret';

    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'google-access-token' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ email: 'buyer@test.com', name: 'Buyer' }) }) as unknown as typeof fetch;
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

  it('redirects a returning, complete Google profile to / with ?google_logged_in=true (unchanged)', async () => {
    mockGoogleLoginOrRegister.mockResolvedValue({
      accessToken: 'at', refreshToken: 'rt', isNewUser: false, isProfileComplete: true,
    });

    const res = (await GET(makeRequest())) as unknown as { headers: { get: (k: string) => string | null } };
    const location = res.headers.get('location');
    expect(location).toContain('google_logged_in=true');
    expect(location).not.toContain('/completar-perfil');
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
});

describe('GET /api/auth/google/callback — response contract (environment-tiers D5)', () => {
  type Res = { headers: { get: (k: string) => string | null } };

  beforeEach(() => {
    jest.clearAllMocks();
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

  it('a token response without access_token fails before any userinfo call', async () => {
    respondWith({ token_type: 'Bearer' }, { email: 'buyer@test.com' });

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
  });

  it('a userinfo response whose email is not a string fails loudly', async () => {
    respondWith({ access_token: 'google-access-token' }, { email: 42 });

    const res = (await GET(makeRequest())) as unknown as Res;

    expect(res.headers.get('location')).toContain('error=GOOGLE_USER_FETCH_FAILED');
    expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
  });

  describe('MOCK_GOOGLE_AUTH goes through the same userinfo contract', () => {
    function mockRequest(params: Record<string, string>) {
      const search = new URLSearchParams({ code: 'mock-code', ...params });
      return {
        nextUrl: { searchParams: search },
        url: `http://localhost/api/auth/google/callback?${search}`,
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

      expect(mockGoogleLoginOrRegister).toHaveBeenCalledWith('buyer@test.com', 'Buyer');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('a mock identity without an email is rejected like a malformed real one', async () => {
      const res = (await GET(mockRequest({ mock_name: 'Buyer' }))) as unknown as Res;

      expect(res.headers.get('location')).toContain('error=GOOGLE_USER_FETCH_FAILED');
      expect(mockGoogleLoginOrRegister).not.toHaveBeenCalled();
    });
  });
});
