/**
 * `google-login-session-handoff` — every route that issues the session cookies
 * sets them SameSite=Lax (design D1). The Google callback and
 * `completeProfileAction` are covered in their own specs.
 */

const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

jest.mock('@/services/auth.service', () => ({
  AuthService: {
    login: jest.fn().mockResolvedValue({ accessToken: 'at', refreshToken: 'rt' }),
    register: jest.fn().mockResolvedValue({ accessToken: 'at', refreshToken: 'rt' }),
    refreshSession: jest.fn().mockResolvedValue({ accessToken: 'at', refreshToken: 'rt' }),
  },
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    constructor(_body?: unknown, init?: { status?: number }) {
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import { POST as login } from './login/route';
import { POST as register } from './register/route';
import { POST as refresh } from './refresh/route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: { get: (name: string) => (name === 'x-forwarded-for' ? '1.2.3.4' : null) },
  } as unknown as Parameters<typeof login>[0];
}

const VALID_REGISTRATION = {
  agreeToTerms: true,
  registerToken: 'reg-token',
  email: 'ana@example.com',
  password: 'Senha@1234',
  name: 'Ana Silva',
  phone: '(11) 99999-9999',
  cpf: '111.444.777-35',
  address: {
    cep: '01310-100',
    street: 'Av. Paulista',
    number: '1000',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
};

function expectLaxSessionCookies() {
  const names = mockCookieStore.set.mock.calls.map((call) => call[0]);
  expect(names).toEqual(['accessToken', 'refreshToken', 'hasSession']);
  expect(mockCookieStore.set.mock.calls[0][2]).toMatchObject({ httpOnly: true, sameSite: 'lax' });
  expect(mockCookieStore.set.mock.calls[1][2]).toMatchObject({ httpOnly: true, sameSite: 'lax' });
  expect(mockCookieStore.set.mock.calls[2][1]).toBe('1');
  expect(mockCookieStore.set.mock.calls[2][2]).toMatchObject({ httpOnly: false, sameSite: 'lax', path: '/' });
}

describe('session cookies are SameSite=Lax on every issuing route', () => {
  beforeEach(() => jest.clearAllMocks());

  it('POST /api/auth/login', async () => {
    const res = (await login(makeRequest({ email: 'a@b.com', password: 'Senha@1234' }), { params: Promise.resolve({}) })) as unknown as { status: number };
    expect(res.status).toBe(200);
    expectLaxSessionCookies();
  });

  it('POST /api/auth/register', async () => {
    const res = (await register(makeRequest(VALID_REGISTRATION), { params: Promise.resolve({}) })) as unknown as { status: number };
    expect(res.status).toBe(201);
    expectLaxSessionCookies();
  });

  it('POST /api/auth/refresh', async () => {
    mockCookieStore.get.mockReturnValue({ value: 'old-refresh' });
    const res = (await refresh(makeRequest(undefined), { params: Promise.resolve({}) })) as unknown as { status: number };
    expect(res.status).toBe(200);
    expectLaxSessionCookies();
  });

  it('POST /api/auth/refresh aligns refreshToken and hasSession maxAge to remaining Session.expiresAt', async () => {
    mockCookieStore.get.mockReturnValue({ value: 'old-refresh' });
    const { AuthService } = jest.requireMock('@/services/auth.service') as { AuthService: { refreshSession: jest.Mock } };
    const twoDaysLeft = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    AuthService.refreshSession.mockResolvedValueOnce({
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: twoDaysLeft,
    });

    const res = (await refresh(makeRequest(undefined), { params: Promise.resolve({}) })) as unknown as { status: number };

    expect(res.status).toBe(200);
    const refreshOpts = mockCookieStore.set.mock.calls[1][2] as { maxAge: number };
    const hintOpts = mockCookieStore.set.mock.calls[2][2] as { maxAge: number };
    expect(refreshOpts.maxAge).toBeGreaterThanOrEqual(2 * 24 * 60 * 60 - 5);
    expect(refreshOpts.maxAge).toBeLessThanOrEqual(2 * 24 * 60 * 60);
    expect(hintOpts.maxAge).toBe(refreshOpts.maxAge);
  });

  // `session-state-consistency` D4: a grace-window refresh returns no refresh
  // token, and the browser must keep the one the winning refresh set.
  it('POST /api/auth/refresh on the grace path sets only accessToken', async () => {
    mockCookieStore.get.mockReturnValue({ value: 'just-rotated-refresh' });
    const { AuthService } = jest.requireMock('@/services/auth.service') as { AuthService: { refreshSession: jest.Mock } };
    AuthService.refreshSession.mockResolvedValueOnce({ accessToken: 'at' });

    const res = (await refresh(makeRequest(undefined), { params: Promise.resolve({}) })) as unknown as { status: number };

    expect(res.status).toBe(200);
    expect(mockCookieStore.set.mock.calls.map((call) => call[0])).toEqual(['accessToken', 'hasSession']);
    expect(mockCookieStore.delete).not.toHaveBeenCalled();
  });
});
