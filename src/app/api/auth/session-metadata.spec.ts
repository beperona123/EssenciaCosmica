/**
 * `#410` (`fix-session-metadata-ip-user-agent`): auth routes extract client IP
 * and `user-agent` and forward them to `AuthService` on both session creation
 * and refresh.
 */
const mockCookieStore = {
  set: jest.fn(),
  get: jest.fn(),
  delete: jest.fn(),
};

jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers = new Map<string, string>();
    cookies = { set: jest.fn(), delete: jest.fn() };
    constructor(body?: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

jest.mock('@/services/auth.service', () => ({
  AuthService: {
    login: jest.fn(),
    refreshSession: jest.fn(),
    verifyAdminMFA: jest.fn(),
  },
}));

jest.mock('@/lib/adminIpAllowlist', () => ({
  isAllowedAdminIp: jest.fn(() => true),
}));

import { POST as loginPOST } from './login/route';
import { POST as refreshPOST } from './refresh/route';
import { POST as adminVerifyOtpPOST } from '../admin/auth/verify-otp/route';
import { POST as adminRefreshPOST } from '../admin/auth/refresh/route';
import { AuthService } from '@/services/auth.service';
import { ADMIN_REFRESH_TOKEN_COOKIE } from '@/lib/auth/sessionCookie';

function makeRequest(body: unknown, headersMap: Record<string, string> = {}) {
  const lower = Object.fromEntries(
    Object.entries(headersMap).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    json: async () => body,
    headers: { get: (k: string) => lower[k.toLowerCase()] ?? null },
  };
}

describe('auth routes forward client IP and user-agent metadata', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('POST /api/auth/login forwards IP and user-agent to AuthService.login', async () => {
    (AuthService.login as jest.Mock).mockResolvedValueOnce({ accessToken: 'at', refreshToken: 'rt' });

    await loginPOST(
      makeRequest(
        { email: 'buyer@example.com', password: 'Password1!' },
        { 'x-forwarded-for': '203.0.113.11', 'user-agent': 'Chrome/120.0' },
      ) as never,
      { params: Promise.resolve({}) },
    );

    expect(AuthService.login).toHaveBeenCalledWith(
      'buyer@example.com',
      'Password1!',
      '203.0.113.11',
      { userAgent: 'Chrome/120.0' },
    );
  });

  it('POST /api/auth/refresh forwards IP and user-agent to AuthService.refreshSession', async () => {
    mockCookieStore.get.mockImplementation((name: string) =>
      name === 'refreshToken' ? { value: 'rt-old' } : undefined,
    );
    (AuthService.refreshSession as jest.Mock).mockResolvedValueOnce({
      accessToken: 'at-new',
      refreshToken: 'rt-new',
      expiresAt: new Date(Date.now() + 3600_000),
    });

    await refreshPOST(
      makeRequest({}, { 'x-forwarded-for': '203.0.113.12', 'user-agent': 'Firefox/130.0' }) as never,
      { params: Promise.resolve({}) },
    );

    expect(AuthService.refreshSession).toHaveBeenCalledWith(
      'rt-old',
      'storefront',
      '203.0.113.12',
      'Firefox/130.0',
    );
  });

  it('POST /api/admin/auth/verify-otp forwards IP and user-agent to AuthService.verifyAdminMFA', async () => {
    (AuthService.verifyAdminMFA as jest.Mock).mockResolvedValueOnce({ accessToken: 'at', refreshToken: 'rt' });

    await adminVerifyOtpPOST(
      makeRequest(
        { email: 'admin@example.com', password: 'Password1!', code: '123456' },
        { 'x-forwarded-for': '198.51.100.3', 'user-agent': 'AdminAgent/1.0' },
      ) as never,
      { params: Promise.resolve({}) },
    );

    expect(AuthService.verifyAdminMFA).toHaveBeenCalledWith(
      'admin@example.com',
      'Password1!',
      '123456',
      '198.51.100.3',
      'AdminAgent/1.0',
    );
  });

  it('POST /api/admin/auth/refresh forwards IP and user-agent to AuthService.refreshSession', async () => {
    mockCookieStore.get.mockImplementation((name: string) =>
      name === ADMIN_REFRESH_TOKEN_COOKIE ? { value: 'admin-rt-old' } : undefined,
    );
    (AuthService.refreshSession as jest.Mock).mockResolvedValueOnce({
      accessToken: 'admin-at-new',
      refreshToken: 'admin-rt-new',
      expiresAt: new Date(Date.now() + 3600_000),
    });

    await adminRefreshPOST(
      makeRequest({}, { 'x-forwarded-for': '198.51.100.4', 'user-agent': 'AdminRefresh/2.0' }) as never,
      { params: Promise.resolve({}) },
    );

    expect(AuthService.refreshSession).toHaveBeenCalledWith(
      'admin-rt-old',
      'admin',
      '198.51.100.4',
      'AdminRefresh/2.0',
    );
  });
});
