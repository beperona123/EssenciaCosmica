jest.mock('@/prisma/db', () => ({ db: {} }));

import { PAID_ORDER_STATUSES } from '@/lib/constants/order-status';
import { UNITS_SOLD_STATUSES } from './product-sales.service';

describe('product-sales.service', () => {
  it('counts exactly the paid order statuses (order-status-model), never REPLACED or CANCELLED', () => {
    expect([...UNITS_SOLD_STATUSES].sort()).toEqual([...PAID_ORDER_STATUSES].sort());
    expect(UNITS_SOLD_STATUSES).not.toContain('REPLACED');
    expect(UNITS_SOLD_STATUSES).not.toContain('CANCELLED');
    expect(UNITS_SOLD_STATUSES).not.toContain('AWAITING_PAYMENT');
  });
});
