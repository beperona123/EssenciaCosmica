/**
 * `fix-api-abuse-limits` (SEC-A12): the order and quote routes refuse oversized lines and coupon lists
 * with 422 before any database or carrier call. The bounds run on the raw body, ahead of the schema.
 */
import { MAX_COUPON_CODE_LENGTH, MAX_COUPON_CODES, MAX_ORDER_LINES } from '@/lib/constants/api-limits';
import { InputLimitExceededError } from '@/lib/errors';
import { assertCheckoutInputBounds } from './checkoutInputBounds';

const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ productId: `p${i}`, quantity: 1 }));

describe('assertCheckoutInputBounds', () => {
  it('accepts a normal cart', () => {
    expect(() => assertCheckoutInputBounds({ lines: lines(3), couponCodes: ['PROMO10'] })).not.toThrow();
  });

  it('accepts exactly the maximum', () => {
    const codes = Array.from({ length: MAX_COUPON_CODES }, () => 'A'.repeat(MAX_COUPON_CODE_LENGTH));
    expect(() => assertCheckoutInputBounds({ lines: lines(MAX_ORDER_LINES), couponCodes: codes })).not.toThrow();
  });

  it('refuses more lines than the maximum with 422 and pt-BR copy', () => {
    try {
      assertCheckoutInputBounds({ lines: lines(MAX_ORDER_LINES + 1) });
      throw new Error('expected a throw');
    } catch (error) {
      expect(error).toBeInstanceOf(InputLimitExceededError);
      expect((error as InputLimitExceededError).statusCode).toBe(422);
      expect((error as InputLimitExceededError).userMessage).toMatch(/itens/i);
    }
  });

  it('refuses ten thousand lines', () => {
    expect(() => assertCheckoutInputBounds({ lines: lines(10_000) })).toThrow(InputLimitExceededError);
  });

  it('refuses too many coupon codes', () => {
    const codes = Array.from({ length: MAX_COUPON_CODES + 1 }, (_, i) => `C${i}`);
    expect(() => assertCheckoutInputBounds({ lines: lines(1), couponCodes: codes })).toThrow(InputLimitExceededError);
  });

  it('refuses a coupon code that is too long', () => {
    expect(() =>
      assertCheckoutInputBounds({ lines: lines(1), couponCodes: ['A'.repeat(MAX_COUPON_CODE_LENGTH + 1)] }),
    ).toThrow(InputLimitExceededError);
  });

  it.each([[null], [undefined], ['text'], [42], [[]], [{}]])('leaves malformed input %p to the schema', (body) => {
    expect(() => assertCheckoutInputBounds(body)).not.toThrow();
  });

  it('does not check coupons on the pre-auth shipping quote, which has none', () => {
    expect(() => assertCheckoutInputBounds({ lines: lines(2) }, { coupons: false })).not.toThrow();
    expect(() => assertCheckoutInputBounds({ lines: lines(2), couponCodes: ['x'.repeat(500)] }, { coupons: false })).not.toThrow();
  });
});
