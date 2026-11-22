import { ORDER_STATUSES } from '@/lib/constants/order-status';
import { NON_COUNTING_ORDER_STATUS, redemptionCounts } from './counting-redemptions';

jest.mock('@/prisma/db', () => ({ db: { raw: { sql: jest.fn() } } }));

describe('redemptionCounts', () => {
  it('stops counting a redemption only when its order is cancelled', () => {
    expect(redemptionCounts('CANCELLED')).toBe(false);
    expect(NON_COUNTING_ORDER_STATUS).toBe('CANCELLED');
  });

  it.each(ORDER_STATUSES.filter((status) => status !== 'CANCELLED'))(
    'counts a redemption whose order is %s (reserved while it awaits payment, definitive once paid)',
    (status) => {
      expect(redemptionCounts(status)).toBe(true);
    },
  );
});
