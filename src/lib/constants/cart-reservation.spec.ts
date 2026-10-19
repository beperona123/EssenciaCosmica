import { CART_RESERVATION_TTL_SECONDS } from './cart-reservation';

describe('cart-reservation constants', () => {
  it('defaults CART_RESERVATION_TTL_SECONDS to 1800 (30 minutes)', () => {
    expect(CART_RESERVATION_TTL_SECONDS).toBe(1800);
  });
});
