/**
 * `getUserAction` answers `null` instead of an error, so it bypasses
 * `toActionError`: it reports an unexpected refresh failure itself, and never
 * an expired or refused session.
 */
jest.unmock('@/actions/authActions');
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  getClient: jest.fn(() => ({})),
}));
jest.mock('@/lib/auth/jwt');
const mockRefreshSession = jest.fn();
jest.mock('@/services/auth.service', () => ({
  AuthService: { refreshSession: (...args: unknown[]) => mockRefreshSession(...args) },
}));
jest.mock('next/headers');

import * as Sentry from '@sentry/nextjs';
import { cookies, headers } from 'next/headers';
import { AuthenticationError, AuthorizationError, InfrastructureError } from '@/lib/errors';
import { getUserAction } from './authActions';

const captureException = jest.mocked(Sentry.captureException);

describe('getUserAction — error reporting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const cookieStore = {
      get: jest.fn((name: string) => (name === 'refreshToken' ? { value: 'refresh' } : undefined)),
      set: jest.fn(),
      delete: jest.fn(),
    };
    jest.mocked(cookies).mockResolvedValue(cookieStore as unknown as Awaited<ReturnType<typeof cookies>>);
    jest.mocked(headers).mockResolvedValue(new Headers({ 'x-forwarded-for': '203.0.113.7' }) as unknown as Awaited<ReturnType<typeof headers>>);
  });

  it('reports an infrastructure failure of the refresh and still answers null', async () => {
    const error = new InfrastructureError('redis unreachable');
    mockRefreshSession.mockRejectedValueOnce(error);

    expect(await getUserAction()).toBeNull();

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'action' },
      extra: { where: 'getUserAction' },
    });
  });

  it.each([new AuthorizationError('Sessão expirada', 'SESSION_EXPIRED'), new AuthenticationError()])(
    'does not report the expected refusal %p',
    async (error) => {
      mockRefreshSession.mockRejectedValueOnce(error);

      expect(await getUserAction()).toBeNull();

      expect(captureException).not.toHaveBeenCalled();
    },
  );
});
