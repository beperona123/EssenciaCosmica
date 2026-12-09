/**
 * `session-state-consistency` D7 — logout revokes the refresh session, not only
 * the access token, and always clears both cookies.
 */

const cookieValues: Record<string, string | undefined> = {};
const mockCookieStore = {
  get: jest.fn((name: string) => (cookieValues[name] ? { value: cookieValues[name] } : undefined)),
  set: jest.fn(),
  delete: jest.fn(),
};
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

const logout = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/auth.service', () => ({
  AuthService: { logout: (...args: unknown[]) => logout(...args) },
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

import { POST } from './route';

const call = () =>
  POST({ headers: { get: () => null } } as unknown as Parameters<typeof POST>[0], { params: Promise.resolve({}) }) as unknown as Promise<{ status: number }>;

describe('POST /api/auth/logout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of Object.keys(cookieValues)) delete cookieValues[key];
  });

  it('revokes with both the access and the refresh token', async () => {
    cookieValues.accessToken = 'at';
    cookieValues.refreshToken = 'rt';

    const res = await call();

    expect(res.status).toBe(200);
    expect(logout).toHaveBeenCalledWith('at', 'rt');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('accessToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('refreshToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('hasSession');
  });

  it('revokes the session even when the access token has already expired', async () => {
    cookieValues.refreshToken = 'rt';

    await call();

    expect(logout).toHaveBeenCalledWith(undefined, 'rt');
  });

  it('still clears both cookies when revocation fails, and reports the failure', async () => {
    cookieValues.accessToken = 'at';
    cookieValues.refreshToken = 'rt';
    const { InfrastructureError } = jest.requireActual('@/lib/errors') as typeof import('@/lib/errors');
    logout.mockRejectedValueOnce(new InfrastructureError('Postgres timeout'));

    const res = await call();

    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(mockCookieStore.delete).toHaveBeenCalledWith('accessToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('refreshToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('hasSession');
  });

  it('succeeds and clears cookies with no session cookies at all', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(mockCookieStore.delete).toHaveBeenCalledWith('refreshToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('hasSession');
  });
});
