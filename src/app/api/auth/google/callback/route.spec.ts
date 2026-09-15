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
    expect(mockCookieStore.set).toHaveBeenCalledWith('accessToken', 'at', expect.any(Object));
    expect(mockCookieStore.set).toHaveBeenCalledWith('refreshToken', 'rt', expect.any(Object));
  });
});
