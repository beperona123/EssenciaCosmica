/**
 * `keepThisDeviceSignedIn` runs after a credential change has committed: its
 * failure is logged and now also reported, but never reaches the buyer, who
 * still gets the success of the change.
 */
jest.unmock('@/actions/profileActions');
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  getClient: jest.fn(() => ({})),
}));
const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
  headers: jest.fn(() => Promise.resolve(new Headers())),
}));
const mockGetUserAction = jest.fn();
jest.mock('./authActions', () => ({ getUserAction: (...args: unknown[]) => mockGetUserAction(...args) }));
const mockReissue = jest.fn();
jest.mock('@/services/auth.service', () => ({
  AuthService: { reissueAccessToken: (...args: unknown[]) => mockReissue(...args) },
}));
const mockConfirmEmailChange = jest.fn();
jest.mock('@/services/auth/emailChange.service', () => ({
  EmailChangeService: { confirmEmailChange: (...args: unknown[]) => mockConfirmEmailChange(...args) },
}));
jest.mock('@/services/profile.service', () => ({ ProfileService: {} }));
// profileActions reads the account directly; no unit spec reaches a real database or Redis.
jest.mock('@/prisma/db', () => ({ db: { orm: { public: {} } } }));
jest.mock('@/lib/redis', () => ({ redis: {} }));
jest.mock('@/services/address.service', () => ({ AddressService: {} }));

import * as Sentry from '@sentry/nextjs';
import { ExternalServiceError } from '@/lib/errors';
import { confirmEmailChangeAction } from './profileActions';

const captureException = jest.mocked(Sentry.captureException);

describe('keepThisDeviceSignedIn — error reporting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetUserAction.mockResolvedValue({ userId: 'u1' });
    mockCookieStore.get.mockReturnValue({ value: 'this-device-refresh' });
    mockConfirmEmailChange.mockResolvedValue({});
  });
  afterEach(() => jest.restoreAllMocks());

  it('reports a failed reissue once, without failing the action', async () => {
    const error = new ExternalServiceError('redis time failed');
    mockReissue.mockRejectedValueOnce(error);

    const result = await confirmEmailChangeAction({ code: '123456' });

    expect(result).not.toHaveProperty('error');
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'action' },
      extra: { where: 'keepThisDeviceSignedIn' },
    });
  });

  it('reports nothing when the cookie is reissued', async () => {
    mockReissue.mockResolvedValueOnce('new-access-token');

    await confirmEmailChangeAction({ code: '123456' });

    expect(captureException).not.toHaveBeenCalled();
  });
});
