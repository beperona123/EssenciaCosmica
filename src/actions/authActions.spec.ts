jest.unmock('@/actions/authActions');

import { getUserAction } from './authActions';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { cookies, headers } from 'next/headers';
import { AuthorizationError } from '@/lib/errors';

jest.mock('@/lib/auth/jwt');
const mockRefreshSession = jest.fn();
jest.mock('@/services/auth.service', () => ({
  AuthService: {
    refreshSession: (...args: unknown[]) => mockRefreshSession(...args),
  },
}));
jest.mock('next/headers');

describe('authActions — getUserAction', () => {
  const mockCookieStore = {
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
  };

  const mockHeaderStore = {
    get: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (cookies as unknown as jest.Mock).mockResolvedValue(mockCookieStore);
    (headers as unknown as jest.Mock).mockResolvedValue(mockHeaderStore);
    mockHeaderStore.get.mockReturnValue('127.0.0.1');
  });

  it('returns payload when accessToken is valid without refreshing', async () => {
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'accessToken') return { value: 'valid-access-token' };
      return undefined;
    });
    (verifyAccessToken as jest.Mock).mockResolvedValueOnce({
      userId: 'user-1',
      role: 'CUSTOMER',
    });

    const user = await getUserAction();

    expect(user).toEqual({ userId: 'user-1', role: 'CUSTOMER' });
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it('refreshes the session when accessToken is missing or expired but refreshToken is valid', async () => {
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'accessToken') return undefined; // expired/missing
      if (name === 'refreshToken') return { value: 'valid-refresh-token' };
      return undefined;
    });

    mockRefreshSession.mockResolvedValueOnce({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    });

    (verifyAccessToken as jest.Mock).mockResolvedValueOnce({
      userId: 'user-1',
      role: 'CUSTOMER',
    });

    const user = await getUserAction();

    expect(mockRefreshSession).toHaveBeenCalledWith(
      'valid-refresh-token',
      'storefront',
      expect.any(String),
      '127.0.0.1',
    );
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'accessToken',
      'new-access-token',
      expect.any(Object),
    );
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'refreshToken',
      'new-refresh-token',
      expect.any(Object),
    );
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'hasSession',
      '1',
      expect.objectContaining({ httpOnly: false, sameSite: 'lax', path: '/' }),
    );
    expect(user).toEqual({ userId: 'user-1', role: 'CUSTOMER' });
  });

  it('returns null and clears cookies when refreshToken is refused', async () => {
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'accessToken') return undefined;
      if (name === 'refreshToken') return { value: 'revoked-refresh-token' };
      return undefined;
    });

    mockRefreshSession.mockRejectedValueOnce(
      new AuthorizationError('Sessão expirada', 'SESSION_EXPIRED'),
    );

    const user = await getUserAction();

    expect(user).toBeNull();
    expect(mockCookieStore.delete).toHaveBeenCalledWith('accessToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('refreshToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('hasSession');
  });

  it('clears session cookies including hasSession when refreshToken is missing and hasSession=1 is present', async () => {
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'hasSession') return { value: '1' };
      return undefined;
    });

    const user = await getUserAction();

    expect(user).toBeNull();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockCookieStore.delete).toHaveBeenCalledWith('accessToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('refreshToken');
    expect(mockCookieStore.delete).toHaveBeenCalledWith('hasSession');
  });

  it('returns null when no cookies are present without deleting cookies', async () => {
    mockCookieStore.get.mockReturnValue(undefined);

    const user = await getUserAction();

    expect(user).toBeNull();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockCookieStore.delete).not.toHaveBeenCalled();
  });
});
