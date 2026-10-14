/**
 * `google-sign-in-feedback` D2/D4 — the authorization request binds the round
 * trip to this browser with a one-time `state` cookie and asks Google for its
 * account chooser, not a forced consent screen.
 */

const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    location?: string;
    constructor(_body?: unknown, init?: { status?: number }) {
      this.status = init?.status ?? 200;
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

function makeRequest(host = 'localhost:3000', search = '') {
  return {
    url: `http://${host}/api/auth/google${search}`,
    nextUrl: new URL(`http://${host}/api/auth/google${search}`),
    method: 'GET',
    headers: { get: (name: string) => (name === 'host' ? host : null) },
  } as unknown as Parameters<typeof GET>[0];
}

async function start(host?: string, search?: string) {
  const res = (await GET(makeRequest(host, search), { params: Promise.resolve({}) })) as unknown as { status: number; location: string };
  return { res, url: new URL(res.location) };
}

const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;

describe('GET /api/auth/google', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'test-client-id';
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
  });
  afterAll(() => {
    if (ORIGINAL_APP_URL === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL;
  });

  it('sends the same one-time state it stores in a short-lived httpOnly Lax cookie', async () => {
    const { res, url } = await start();
    expect(res.status).toBe(307);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');

    const state = url.searchParams.get('state');
    expect(state).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'googleOAuthState',
      state,
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 10 * 60, path: '/api/auth/google' }),
    );
  });

  it('remembers a same-origin returnTo next to the state, for the callback (auth "Login returns to the page that required it")', async () => {
    await start(undefined, '?returnTo=%2Fperfil%2Fpedidos%2Forder-1');
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'googleOAuthReturnTo',
      '/perfil/pedidos/order-1',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/api/auth/google' }),
    );
  });

  it('stores no returnTo for a foreign or missing value', async () => {
    await start(undefined, '?returnTo=%2F%2Fevil.test');
    await start();
    expect(mockCookieStore.set).not.toHaveBeenCalledWith('googleOAuthReturnTo', expect.anything(), expect.anything());
  });

  it('a start without a returnTo clears one left by an abandoned earlier attempt', async () => {
    await start();
    expect(mockCookieStore.delete).toHaveBeenCalledWith({ name: 'googleOAuthReturnTo', path: '/api/auth/google' });
  });

  it('uses a new state on every start', async () => {
    const first = (await start()).url.searchParams.get('state');
    const second = (await start()).url.searchParams.get('state');
    expect(first).not.toBe(second);
  });

  it("asks for Google's account chooser and no offline access", async () => {
    const { url } = await start();
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.has('access_type')).toBe(false);
    expect(url.searchParams.get('scope')).toBe('email profile');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('test-client-id');
  });

  describe('canonical host (the state cookie must live where Google returns)', () => {
    it('sends a visitor on another host to the configured app host first, setting no cookie', async () => {
      process.env.NEXT_PUBLIC_APP_URL = 'https://essencia.com';
      const { res, url } = await start('www.essencia.com');
      expect(res.status).toBe(307);
      expect(url.href).toBe('https://essencia.com/api/auth/google');
      expect(mockCookieStore.set).not.toHaveBeenCalled();
    });

    it('starts normally on the configured host, with the matching redirect_uri', async () => {
      process.env.NEXT_PUBLIC_APP_URL = 'https://essencia.com';
      const { url } = await start('essencia.com');
      expect(url.hostname).toBe('accounts.google.com');
      expect(url.searchParams.get('redirect_uri')).toBe('https://essencia.com/api/auth/google/callback');
      expect(mockCookieStore.set).toHaveBeenCalled();
    });

    it('fails closed instead of guessing a localhost redirect_uri when no app URL is configured', async () => {
      delete process.env.NEXT_PUBLIC_APP_URL;
      const res = (await GET(makeRequest(), { params: Promise.resolve({}) })) as unknown as { status: number };
      expect(res.status).toBe(500);
      expect(mockCookieStore.set).not.toHaveBeenCalled();
    });
  });
});
