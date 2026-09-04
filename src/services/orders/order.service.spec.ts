import { ValidationError } from '@/lib/errors';

// This suite only exercises priceCart(), which never touches the DB — but
// order.service.ts imports the real (ESM-only) @/prisma/db for its other
// methods, which the CJS unit-test runner can't require(). Stub it out.
jest.mock('@/prisma/db', () => ({ db: { orm: { public: {} } } }));
jest.mock('./resolve-batch', () => ({
  resolveSellableBatch: jest.fn(),
}));
jest.mock('@/services/promotions/promotion.service', () => ({
  PromotionService: { evaluate: jest.fn() },
}));

import { resolveSellableBatch } from './resolve-batch';
import { PromotionService } from '@/services/promotions/promotion.service';
import { OrderService } from './order.service';

const mockResolve = resolveSellableBatch as jest.Mock;
const mockEvaluate = PromotionService.evaluate as jest.Mock;

describe('OrderService.priceCart', () => {
  beforeEach(() => {
    mockResolve.mockReset();
    mockEvaluate.mockReset();
    mockEvaluate.mockResolvedValue({ applied: [], totalDiscount: 0 });
  });

  it('rejects an empty cart', async () => {
    await expect(
      OrderService.priceCart({ lines: [], couponCodes: [], userId: null, shipping: 10 }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects a non-positive or fractional quantity', async () => {
    mockResolve.mockResolvedValue({ id: 'b1', preSalePrice: null, regularPrice: 10, availableQuantity: 5 });
    await expect(
      OrderService.priceCart({
        lines: [{ productId: 'p1', quantity: 0 }],
        couponCodes: [],
        userId: null,
        shipping: 0,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('resolves each line to a batch, prices preSalePrice over regularPrice, and sums the subtotal', async () => {
    mockResolve.mockImplementation(async (productId: string) =>
      productId === 'p1'
        ? { id: 'batch-1', preSalePrice: 40, regularPrice: 50, availableQuantity: 10 }
        : { id: 'batch-2', preSalePrice: null, regularPrice: 20, availableQuantity: 10 },
    );

    const result = await OrderService.priceCart({
      lines: [
        { productId: 'p1', quantity: 2 }, // 40 * 2 = 80
        { productId: 'p2', quantity: 3 }, // 20 * 3 = 60
      ],
      couponCodes: [],
      userId: 'user-1',
      shipping: 15,
    });

    expect(result.lines).toEqual([
      { productId: 'p1', batchId: 'batch-1', quantity: 2, unitPrice: 40 },
      { productId: 'p2', batchId: 'batch-2', quantity: 3, unitPrice: 20 },
    ]);
    expect(result.subtotal).toBe(140);
    expect(result.shipping).toBe(15);
    expect(result.discount).toBe(0);
    expect(result.total).toBe(155);

    expect(mockEvaluate).toHaveBeenCalledWith({
      lines: [
        { productId: 'p1', unitPrice: 40, quantity: 2 },
        { productId: 'p2', unitPrice: 20, quantity: 3 },
      ],
      userId: 'user-1',
      enteredCodes: [],
    });
  });

  it('subtracts the promotion engine total from subtotal + shipping', async () => {
    mockResolve.mockResolvedValue({ id: 'batch-1', preSalePrice: null, regularPrice: 100, availableQuantity: 10 });
    mockEvaluate.mockResolvedValue({
      applied: [{ promotionId: 'promo-1', code: null, name: 'Promo', discountType: 'PERCENTAGE', value: 10, targetType: 'CART_TOTAL', appliedAmount: 10 }],
      totalDiscount: 10,
    });

    const result = await OrderService.priceCart({
      lines: [{ productId: 'p1', quantity: 1 }],
      couponCodes: [],
      userId: null,
      shipping: 20,
    });

    expect(result.subtotal).toBe(100);
    expect(result.discount).toBe(10);
    expect(result.total).toBe(110); // 100 + 20 - 10
    expect(result.applied).toHaveLength(1);
  });
});
