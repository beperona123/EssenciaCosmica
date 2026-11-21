import { toOrderPromotionInputs } from './mapping';
import type { EvalResult } from './promotions.types';

describe('toOrderPromotionInputs', () => {
  it('produces one snapshot row per applied promotion', () => {
    const result: EvalResult = {
      totalDiscount: 35,
      rejected: [],
      applied: [
        {
          promotionId: 'a',
          code: null,
          name: 'Automática',
          discountType: 'FIXED',
          value: 20,
          targetType: 'CART_TOTAL',
          appliedAmount: 20,
        },
        {
          promotionId: 'b',
          code: 'CUPOM',
          name: 'Cupom',
          discountType: 'PERCENTAGE',
          value: 10,
          targetType: 'CART_TOTAL',
          appliedAmount: 15,
        },
      ],
    };

    expect(toOrderPromotionInputs('order-1', result)).toEqual([
      {
        orderId: 'order-1',
        promotionId: 'a',
        code: null,
        name: 'Automática',
        discountType: 'FIXED',
        value: 20,
        targetType: 'CART_TOTAL',
        appliedAmount: 20,
      },
      {
        orderId: 'order-1',
        promotionId: 'b',
        code: 'CUPOM',
        name: 'Cupom',
        discountType: 'PERCENTAGE',
        value: 10,
        targetType: 'CART_TOTAL',
        appliedAmount: 15,
      },
    ]);
  });

  it('returns an empty list when nothing was applied', () => {
    expect(toOrderPromotionInputs('order-1', { applied: [], totalDiscount: 0 })).toEqual([]);
  });
});
