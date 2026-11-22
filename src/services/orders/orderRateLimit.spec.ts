/**
 * `fix-api-abuse-limits` (SEC-A12): order submissions, quotes and Pix requests are counted per signed-in
 * buyer (user id) and per client IP, in separate scopes, with pt-BR copy on refusal.
 */
import {
  ORDER_QUOTES_PER_WINDOW,
  ORDER_RATE_WINDOW_SECONDS,
  ORDER_SUBMITS_PER_WINDOW,
  PIX_REQUESTS_PER_WINDOW,
} from '@/lib/constants/api-limits';

const mockCheck = jest.fn();
jest.mock('@/lib/rateLimiter', () => ({
  RateLimiter: { check: (...args: unknown[]) => mockCheck(...args) },
}));

import { enforceOrderRateLimit } from './orderRateLimit';

describe('enforceOrderRateLimit', () => {
  beforeEach(() => mockCheck.mockReset());

  it.each([
    ['submit', ORDER_SUBMITS_PER_WINDOW, 'order_submit'],
    ['quote', ORDER_QUOTES_PER_WINDOW, 'order_quote'],
    ['pix', PIX_REQUESTS_PER_WINDOW, 'order_pix'],
  ] as const)('limits %s per buyer and per IP in its own scope', async (kind, limit, prefix) => {
    await enforceOrderRateLimit(kind, 'user-1', '203.0.113.9');

    expect(mockCheck).toHaveBeenCalledTimes(1);
    const options = mockCheck.mock.calls[0][0];
    expect(options).toMatchObject({
      prefix,
      identifier: 'user-1',
      identifierLimit: limit,
      ip: '203.0.113.9',
      windowSeconds: ORDER_RATE_WINDOW_SECONDS,
    });
    // The IP bound is looser than the buyer's: several buyers can share a carrier-grade NAT address.
    expect(options.ipLimit).toBeGreaterThanOrEqual(limit);
    expect(options.customMessage).toMatch(/tentativas|muitas|aguarde/i);
  });

  it('lets the limiter error (429) through', async () => {
    const error = new Error('429');
    mockCheck.mockRejectedValueOnce(error);
    await expect(enforceOrderRateLimit('submit', 'user-1', '203.0.113.9')).rejects.toBe(error);
  });
});
