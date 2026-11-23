/**
 * `lookupCepAction` rethrows a rate-limiter failure past `toActionError`: it
 * reports that failure itself, once, and keeps rethrowing the same error.
 */
jest.unmock('@/actions/addressActions');
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  getClient: jest.fn(() => ({})),
}));
jest.mock('next/headers', () => ({
  headers: jest.fn(() => Promise.resolve(new Headers({ 'x-forwarded-for': '203.0.113.7' }))),
}));
jest.mock('./authActions', () => ({ getUserAction: jest.fn() }));
jest.mock('@/services/address.service', () => ({ AddressService: {} }));
const mockCheck = jest.fn();
jest.mock('@/lib/rateLimiter', () => ({
  RateLimiter: { check: (...args: unknown[]) => mockCheck(...args) },
}));
jest.mock('@/services/address/cep.service', () => ({ CepService: { lookup: jest.fn() } }));

import * as Sentry from '@sentry/nextjs';
import { RateLimitError, ServiceUnavailableError } from '@/lib/errors';
import { lookupCepAction } from './addressActions';

const captureException = jest.mocked(Sentry.captureException);

describe('lookupCepAction — error reporting', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reports the rethrown limiter outage once and rethrows the same error', async () => {
    const error = new ServiceUnavailableError('redis down');
    mockCheck.mockRejectedValueOnce(error);

    await expect(lookupCepAction('01310-100')).rejects.toBe(error);

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'action' },
      extra: { where: 'lookupCepAction' },
    });
  });

  it('does not report a rate-limit answer', async () => {
    mockCheck.mockRejectedValueOnce(new RateLimitError());

    expect(await lookupCepAction('01310-100')).toEqual({ status: 'rate_limited' });

    expect(captureException).not.toHaveBeenCalled();
  });
});
