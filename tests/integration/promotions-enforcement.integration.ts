import crypto from 'crypto';
import { db } from '@/prisma/db';
import { PromotionService } from '@/services/promotions/promotion.service';

async function seedUser(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email: `promo-${id}@test.com`,
    name: 'Cliente Promo',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  return id;
}

async function seedOrder(userId: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Order.create({
    id,
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    updatedAt: new Date(),
  });
  return id;
}

interface PromoOverrides {
  name?: string;
  code?: string | null;
  isAutomatic?: boolean;
  discountType?: 'PERCENTAGE' | 'FIXED';
  value?: string;
  targetType?: 'CART_TOTAL' | 'SPECIFIC_PRODUCT';
  targetProductId?: string | null;
  minimumSubtotal?: string | null;
  minimumQuantity?: number | null;
  usageLimit?: number | null;
  usageLimitPerUser?: number | null;
  stackable?: boolean;
  isActive?: boolean;
}

async function seedPromotion(over: PromoOverrides = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Promotion.create({
    id,
    name: over.name ?? 'Promo',
    code: over.code ?? null,
    isAutomatic: over.isAutomatic ?? true,
    discountType: over.discountType ?? 'PERCENTAGE',
    value: over.value ?? '10',
    targetType: over.targetType ?? 'CART_TOTAL',
    targetProductId: over.targetProductId ?? null,
    minimumSubtotal: over.minimumSubtotal ?? null,
    minimumQuantity: over.minimumQuantity ?? null,
    usageLimit: over.usageLimit ?? null,
    usageLimitPerUser: over.usageLimitPerUser ?? null,
    stackable: over.stackable ?? true,
    isActive: over.isActive ?? true,
    updatedAt: new Date(),
  });
  return id;
}

const CART = [{ productId: 'A', unitPrice: 100, quantity: 2 }]; // subtotal 200

describe('PromotionService.evaluate (integration)', () => {
  it('applies an active automatic promotion loaded from the database', async () => {
    await seedPromotion({ name: 'Automática 10%', discountType: 'PERCENTAGE', value: '10' });

    const result = await PromotionService.evaluate({
      lines: CART,
      userId: null,
      enteredCodes: [],
    });

    expect(result.applied).toHaveLength(1);
    expect(result.applied[0].name).toBe('Automática 10%');
    expect(result.applied[0].appliedAmount).toBe(20);
    expect(result.totalDiscount).toBe(20);
  });

  it('ignores an inactive promotion', async () => {
    await seedPromotion({ isActive: false, value: '10' });

    const result = await PromotionService.evaluate({ lines: CART, userId: null, enteredCodes: [] });

    expect(result.applied).toEqual([]);
  });

  it('applies a coded promotion only when its code is entered', async () => {
    await seedPromotion({ isAutomatic: false, code: 'BEMVINDO10', discountType: 'PERCENTAGE', value: '10' });

    const withoutCode = await PromotionService.evaluate({ lines: CART, userId: null, enteredCodes: [] });
    expect(withoutCode.applied).toEqual([]);

    const withCode = await PromotionService.evaluate({
      lines: CART,
      userId: null,
      enteredCodes: ['  bemvindo10 '],
    });
    expect(withCode.applied).toHaveLength(1);
  });

  it('stops applying a per-user-limited coupon once that user has redeemed it', async () => {
    const promotionId = await seedPromotion({
      isAutomatic: false,
      code: 'ONCE',
      discountType: 'FIXED',
      value: '25',
      usageLimitPerUser: 1,
    });
    const userA = await seedUser();
    const userB = await seedUser();

    const first = await PromotionService.evaluate({ lines: CART, userId: userA, enteredCodes: ['ONCE'] });
    expect(first.applied).toHaveLength(1);

    const orderId = await seedOrder(userA);
    await db.orm.public.PromotionRedemption.create({
      id: crypto.randomUUID(),
      promotionId,
      userId: userA,
      orderId,
    });

    const again = await PromotionService.evaluate({ lines: CART, userId: userA, enteredCodes: ['ONCE'] });
    expect(again.applied).toEqual([]);

    const otherUser = await PromotionService.evaluate({ lines: CART, userId: userB, enteredCodes: ['ONCE'] });
    expect(otherUser.applied).toHaveLength(1);
  });

  it('stops applying a globally-limited promotion once the limit is reached', async () => {
    const promotionId = await seedPromotion({ value: '10', usageLimit: 1 });
    const user = await seedUser();

    const before = await PromotionService.evaluate({ lines: CART, userId: user, enteredCodes: [] });
    expect(before.applied).toHaveLength(1);

    const orderId = await seedOrder(user);
    await db.orm.public.PromotionRedemption.create({
      id: crypto.randomUUID(),
      promotionId,
      userId: user,
      orderId,
    });

    const after = await PromotionService.evaluate({ lines: CART, userId: user, enteredCodes: [] });
    expect(after.applied).toEqual([]);
  });
});
