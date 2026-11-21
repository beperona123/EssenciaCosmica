import { computeApplicablePromotions } from './compute';
import type { CartLine, EvalInput, PromotionInput, RedemptionCounts } from './promotions.types';

const NOW = new Date('2026-09-03T12:00:00.000Z');

function promo(over: Partial<PromotionInput> = {}): PromotionInput {
  return {
    id: over.id ?? 'p1',
    name: over.name ?? 'Promo',
    code: over.code ?? null,
    isAutomatic: over.isAutomatic ?? true,
    discountType: over.discountType ?? 'PERCENTAGE',
    value: over.value ?? 10,
    targetType: over.targetType ?? 'CART_TOTAL',
    targetProductId: over.targetProductId ?? null,
    minimumSubtotal: over.minimumSubtotal ?? null,
    minimumQuantity: over.minimumQuantity ?? null,
    usageLimit: over.usageLimit ?? null,
    usageLimitPerUser: over.usageLimitPerUser ?? null,
    stackable: over.stackable ?? true,
    isActive: over.isActive ?? true,
    expirationDate: over.expirationDate ?? null,
    createdAt: over.createdAt ?? new Date('2026-01-01T00:00:00.000Z'),
  };
}

function input(over: Partial<EvalInput> = {}): EvalInput {
  return {
    lines: over.lines ?? [{ productId: 'A', unitPrice: 100, quantity: 2 }],
    userId: 'userId' in over ? (over.userId ?? null) : 'u1',
    enteredCodes: over.enteredCodes ?? [],
    now: over.now ?? NOW,
  };
}

const NO_REDEMPTIONS: RedemptionCounts = { global: {}, perUser: {} };

describe('computeApplicablePromotions', () => {
  describe('candidate selection', () => {
    it('applies no promotion and zero discount when nothing matches', () => {
      const res = computeApplicablePromotions(input(), [], NO_REDEMPTIONS);
      expect(res.applied).toEqual([]);
      expect(res.totalDiscount).toBe(0);
    });

    it('ignores an inactive promotion (automatic or coded)', () => {
      const res = computeApplicablePromotions(
        input({ enteredCodes: ['SAVE'] }),
        [
          promo({ id: 'auto', isActive: false }),
          promo({ id: 'coded', isActive: false, isAutomatic: false, code: 'SAVE' }),
        ],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });

    it('ignores an expired promotion', () => {
      const res = computeApplicablePromotions(
        input(),
        [promo({ expirationDate: new Date('2026-09-03T11:59:59.000Z') })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });

    it('treats a promotion with no expiration as never expired', () => {
      const res = computeApplicablePromotions(input(), [promo({ expirationDate: null })], NO_REDEMPTIONS);
      expect(res.applied).toHaveLength(1);
    });

    it('matches a coupon code case-insensitively after trimming', () => {
      const res = computeApplicablePromotions(
        input({ enteredCodes: ['  bemvindo10 '] }),
        [promo({ isAutomatic: false, code: 'BEMVINDO10', value: 10 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toHaveLength(1);
      expect(res.applied[0].code).toBe('BEMVINDO10');
    });

    it('does not apply a coded promotion whose code was not entered', () => {
      const res = computeApplicablePromotions(
        input({ enteredCodes: ['OTHER'] }),
        [promo({ isAutomatic: false, code: 'BEMVINDO10' })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });
  });

  describe('eligibility thresholds', () => {
    it('excludes a promotion below its minimum subtotal', () => {
      const res = computeApplicablePromotions(
        input({ lines: [{ productId: 'A', unitPrice: 60, quantity: 2 }] }), // subtotal 120
        [promo({ minimumSubtotal: 150 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });

    it('includes a SPECIFIC_PRODUCT promotion when the product-quantity threshold is met', () => {
      const res = computeApplicablePromotions(
        input({ lines: [{ productId: 'X', unitPrice: 10, quantity: 3 }] }),
        [promo({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'X', minimumQuantity: 3, discountType: 'FIXED', value: 5 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toHaveLength(1);
    });

    it('excludes a SPECIFIC_PRODUCT promotion when the product-quantity threshold is not met', () => {
      const res = computeApplicablePromotions(
        input({ lines: [{ productId: 'X', unitPrice: 10, quantity: 2 }] }),
        [promo({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'X', minimumQuantity: 3 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });

    it('excludes a SPECIFIC_PRODUCT promotion when the target product is absent', () => {
      const res = computeApplicablePromotions(
        input({ lines: [{ productId: 'A', unitPrice: 10, quantity: 5 }] }),
        [promo({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'X' })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });

    it('applies CART_TOTAL minimumQuantity against total cart units', () => {
      const lines: CartLine[] = [
        { productId: 'A', unitPrice: 10, quantity: 2 },
        { productId: 'B', unitPrice: 10, quantity: 1 },
      ];
      const below = computeApplicablePromotions(input({ lines }), [promo({ minimumQuantity: 4 })], NO_REDEMPTIONS);
      expect(below.applied).toEqual([]);
      const meets = computeApplicablePromotions(input({ lines }), [promo({ minimumQuantity: 3 })], NO_REDEMPTIONS);
      expect(meets.applied).toHaveLength(1);
    });
  });

  describe('usage limits', () => {
    it('excludes a promotion whose global usage limit is reached', () => {
      const res = computeApplicablePromotions(
        input(),
        [promo({ id: 'g', usageLimit: 100 })],
        { global: { g: 100 }, perUser: {} },
      );
      expect(res.applied).toEqual([]);
    });

    it('excludes a promotion for a user at their per-user limit but keeps it for a fresh user', () => {
      const p = promo({ id: 'pu', isAutomatic: false, code: 'ONCE', usageLimitPerUser: 1 });
      const usedUp = computeApplicablePromotions(
        input({ enteredCodes: ['ONCE'], userId: 'u1' }),
        [p],
        { global: {}, perUser: { pu: 1 } },
      );
      expect(usedUp.applied).toEqual([]);
      const fresh = computeApplicablePromotions(
        input({ enteredCodes: ['ONCE'], userId: 'u2' }),
        [p],
        { global: {}, perUser: {} },
      );
      expect(fresh.applied).toHaveLength(1);
    });

    it('excludes a per-user-limited promotion on an anonymous cart', () => {
      const res = computeApplicablePromotions(
        input({ userId: null, enteredCodes: ['ONCE'] }),
        [promo({ isAutomatic: false, code: 'ONCE', usageLimitPerUser: 2 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied).toEqual([]);
    });
  });

  describe('per-promotion discount amount', () => {
    it('takes a percentage off the cart subtotal for CART_TOTAL', () => {
      const res = computeApplicablePromotions(
        input({ lines: [{ productId: 'A', unitPrice: 100, quantity: 2 }] }), // 200
        [promo({ discountType: 'PERCENTAGE', value: 10 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied[0].appliedAmount).toBe(20);
      expect(res.totalDiscount).toBe(20);
    });

    it('takes a percentage off the target product line total for SPECIFIC_PRODUCT', () => {
      const res = computeApplicablePromotions(
        input({
          lines: [
            { productId: 'X', unitPrice: 40, quantity: 2 }, // line 80
            { productId: 'Y', unitPrice: 60, quantity: 2 }, // line 120 -> cart 200
          ],
        }),
        [promo({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'X', discountType: 'PERCENTAGE', value: 15 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied[0].appliedAmount).toBe(12);
    });

    it('caps a FIXED amount at its base', () => {
      const res = computeApplicablePromotions(
        input({ lines: [{ productId: 'X', unitPrice: 30, quantity: 1 }, { productId: 'Y', unitPrice: 100, quantity: 1 }] }),
        [promo({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'X', discountType: 'FIXED', value: 50 })],
        NO_REDEMPTIONS,
      );
      expect(res.applied[0].appliedAmount).toBe(30);
    });
  });

  describe('stacking, non-stackable override, and subtotal cap', () => {
    const cart = { lines: [{ productId: 'A', unitPrice: 100, quantity: 2 }] }; // subtotal 200

    it('combines two stackable promotions additively', () => {
      const res = computeApplicablePromotions(
        input(cart),
        [
          promo({ id: 'a', stackable: true, discountType: 'FIXED', value: 20 }),
          promo({ id: 'b', stackable: true, discountType: 'FIXED', value: 15, isAutomatic: false, code: 'C' }),
        ],
        NO_REDEMPTIONS,
      );
      const res2 = computeApplicablePromotions(
        input({ ...cart, enteredCodes: ['C'] }),
        [
          promo({ id: 'a', stackable: true, discountType: 'FIXED', value: 20 }),
          promo({ id: 'b', stackable: true, discountType: 'FIXED', value: 15, isAutomatic: false, code: 'C' }),
        ],
        NO_REDEMPTIONS,
      );
      expect(res2.totalDiscount).toBe(35);
      expect(res2.applied.map((a) => a.promotionId)).toEqual(['a', 'b']);
      // sanity: without the code only the automatic one applies
      expect(res.totalDiscount).toBe(20);
    });

    it('applies a non-stackable promotion alone when it beats the stacked total', () => {
      const res = computeApplicablePromotions(
        input({ ...cart, enteredCodes: ['BIG'] }),
        [
          promo({ id: 'x', stackable: false, isAutomatic: false, code: 'BIG', discountType: 'FIXED', value: 50 }),
          promo({ id: 'y', stackable: true, discountType: 'FIXED', value: 20 }),
        ],
        NO_REDEMPTIONS,
      );
      expect(res.applied.map((a) => a.promotionId)).toEqual(['x']);
      expect(res.totalDiscount).toBe(50);
    });

    it('keeps the stack when it beats a weaker non-stackable promotion', () => {
      const res = computeApplicablePromotions(
        input({ ...cart, enteredCodes: ['SMALL'] }),
        [
          promo({ id: 'x', stackable: false, isAutomatic: false, code: 'SMALL', discountType: 'FIXED', value: 10 }),
          promo({ id: 'y', stackable: true, discountType: 'FIXED', value: 20 }),
          promo({ id: 'z', stackable: true, discountType: 'FIXED', value: 15 }),
        ],
        NO_REDEMPTIONS,
      );
      expect(res.applied.map((a) => a.promotionId)).toEqual(['y', 'z']);
      expect(res.totalDiscount).toBe(35);
    });

    it('caps the total at the subtotal and scales each amount proportionally', () => {
      const res = computeApplicablePromotions(
        input(cart), // subtotal 200
        [
          promo({ id: 'a', stackable: true, discountType: 'FIXED', value: 150 }),
          promo({ id: 'b', stackable: true, discountType: 'FIXED', value: 100 }),
        ],
        NO_REDEMPTIONS,
      );
      expect(res.totalDiscount).toBe(200);
      expect(res.applied.reduce((s, a) => s + a.appliedAmount, 0)).toBeCloseTo(200, 2);
      // 150/250*200 = 120 ; remainder 80
      expect(res.applied.find((a) => a.promotionId === 'a')!.appliedAmount).toBe(120);
      expect(res.applied.find((a) => a.promotionId === 'b')!.appliedAmount).toBe(80);
    });

    it('orders applied promotions oldest-first then by id', () => {
      const res = computeApplicablePromotions(
        input(cart),
        [
          promo({ id: 'newer', createdAt: new Date('2026-05-01'), discountType: 'FIXED', value: 5 }),
          promo({ id: 'older', createdAt: new Date('2026-01-01'), discountType: 'FIXED', value: 5 }),
        ],
        NO_REDEMPTIONS,
      );
      expect(res.applied.map((a) => a.promotionId)).toEqual(['older', 'newer']);
    });
  });

  it('returns a self-contained snapshot for every applied promotion', () => {
    const res = computeApplicablePromotions(
      input({ lines: [{ productId: 'A', unitPrice: 100, quantity: 2 }], enteredCodes: ['C'] }),
      [promo({ id: 'p', name: 'Boas-vindas', isAutomatic: false, code: 'C', discountType: 'PERCENTAGE', value: 10, targetType: 'CART_TOTAL' })],
      NO_REDEMPTIONS,
    );
    expect(res.applied[0]).toEqual({
      promotionId: 'p',
      code: 'C',
      name: 'Boas-vindas',
      discountType: 'PERCENTAGE',
      value: 10,
      targetType: 'CART_TOTAL',
      appliedAmount: 20,
    });
  });
  describe('rejected coupons (checkout-coupon-feedback)', () => {
    const coded = (over: Partial<PromotionInput> = {}) =>
      promo({ id: 'c1', isAutomatic: false, code: 'CUPOM20', ...over });
    const run = (p: PromotionInput, over: Partial<EvalInput> = {}, red: RedemptionCounts = NO_REDEMPTIONS) =>
      computeApplicablePromotions(input({ enteredCodes: ['cupom20'], ...over }), [p], red);

    it('reports a minimum subtotal not reached, with the threshold', () => {
      const res = run(coded({ minimumSubtotal: 400 }));
      expect(res.applied).toEqual([]);
      expect(res.rejected).toEqual([{ code: 'CUPOM20', reason: 'MINIMUM_SUBTOTAL', threshold: 400 }]);
    });

    it('reports a minimum quantity not reached (cart total and specific product)', () => {
      expect(run(coded({ minimumQuantity: 5 })).rejected).toEqual([
        { code: 'CUPOM20', reason: 'MINIMUM_QUANTITY', threshold: 5 },
      ]);
      const specific = coded({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'A', minimumQuantity: 3 });
      expect(run(specific).rejected).toEqual([{ code: 'CUPOM20', reason: 'MINIMUM_QUANTITY', threshold: 3 }]);
    });

    it('reports a specific-product coupon whose product is not in the cart as a quantity of 1', () => {
      const res = run(coded({ targetType: 'SPECIFIC_PRODUCT', targetProductId: 'Z' }));
      expect(res.rejected).toEqual([{ code: 'CUPOM20', reason: 'MINIMUM_QUANTITY', threshold: 1 }]);
    });

    it('reports a reached global or per-user usage limit', () => {
      const global = run(coded({ usageLimit: 10 }), {}, { global: { c1: 10 }, perUser: {} });
      expect(global.rejected).toEqual([{ code: 'CUPOM20', reason: 'USAGE_LIMIT', threshold: 10 }]);
      const perUser = run(coded({ usageLimitPerUser: 1 }), {}, { global: {}, perUser: { c1: 1 } });
      expect(perUser.rejected).toEqual([{ code: 'CUPOM20', reason: 'USAGE_LIMIT', threshold: 1 }]);
    });

    it('reports a coupon past its validity window', () => {
      const res = run(coded({ expirationDate: new Date('2026-09-01T00:00:00.000Z') }));
      expect(res.rejected).toEqual([{ code: 'CUPOM20', reason: 'EXPIRED', threshold: null }]);
    });

    it('says nothing about an unknown or inactive code (no enumeration)', () => {
      expect(run(coded({ code: 'OUTRO' })).rejected).toEqual([]);
      expect(run(coded({ isActive: false, minimumSubtotal: 400 })).rejected).toEqual([]);
      expect(computeApplicablePromotions(input({ enteredCodes: ['nada'] }), [], NO_REDEMPTIONS).rejected).toEqual([]);
    });

    it('does not report a coupon that applies, nor an automatic promotion that misses its minimum', () => {
      expect(run(coded()).rejected).toEqual([]);
      const auto = promo({ id: 'auto', minimumSubtotal: 400 });
      expect(computeApplicablePromotions(input(), [auto], NO_REDEMPTIONS).rejected).toEqual([]);
    });
  });
});
