import crypto from 'crypto';
import { db } from '@/prisma/db';
import { OrderService } from '@/services/orders/order.service';
import { testCategoryId } from './fixtures/category';

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: 'Óleo Teste',
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
    description: 'Item de teste',
    ingredients: 'Óleos vegetais e essenciais.',
    volume: '10ml',
    netWeight: '9g',
    ritualGuidance: 'Aplique respirando fundo.',
    aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    ritualPrePhrase: 'Antes de aplicar,',
    ritualPhrase: 'respire fundo.',
    ritualComplementaryText: 'Que seja.',
    precautions: 'Evite contato com os olhos.',
    compositionInci: 'Lavandula angustifolia oil',
    price: '100',
    stock: 100,
    updatedAt: new Date(),
  });
  return id;
}

async function seedBatch(
  productId: string,
  over: {
    status?: 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT';
    preSalePrice?: string | null;
    regularPrice?: string;
    availableQuantity?: number;
  } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id,
    productId,
    totalQuantity: 100,
    availableQuantity: over.availableQuantity ?? 100,
    preSalePrice: over.preSalePrice ?? null,
    regularPrice: over.regularPrice ?? '100.00',
    status: over.status ?? 'ACTIVE',
  });
  return id;
}

async function seedPromotion(over: Record<string, unknown> = {}): Promise<void> {
  await db.orm.public.Promotion.create({
    id: crypto.randomUUID(),
    name: 'Promo',
    code: null,
    isAutomatic: true,
    discountType: 'PERCENTAGE',
    value: '10',
    targetType: 'CART_TOTAL',
    isActive: true,
    updatedAt: new Date(),
    ...over,
  });
}

/**
 * These products carry no physical dimensions, so `ShippingQuoteService`
 * always falls back to the flat per-state `ShippingRule` price (see
 * `checkout-shipping-quote`) rather than calling the carrier — deterministic
 * and network-free for these pricing/promotion-focused tests.
 */
async function seedShippingRule(state: string, price: string): Promise<void> {
  await db.orm.public.ShippingRule.create({
    id: crypto.randomUUID(),
    state,
    price,
    isActive: true,
  });
}

describe('OrderService.priceCart (integration)', () => {
  it('prices a cart against real batches and a real automatic promotion', async () => {
    const productId = await seedProduct();
    await seedBatch(productId, { regularPrice: '100.00' });
    await seedPromotion({ name: 'Automática 10%', value: '10' });
    await seedShippingRule('SP', '15.00');

    const result = await OrderService.priceCart({
      lines: [{ productId, quantity: 2 }], // subtotal 200
      couponCodes: [],
      userId: null,
      toCep: '01000000',
      toState: 'SP',
    });

    expect(result.subtotal).toBe(200);
    expect(result.applied).toHaveLength(1);
    expect(result.applied[0].name).toBe('Automática 10%');
    expect(result.discount).toBe(20);
    expect(result.total).toBe(195); // 200 + 15 - 20
  });

  it('applies a coded promotion only when its code is entered', async () => {
    const productId = await seedProduct();
    await seedBatch(productId, { regularPrice: '50.00' });
    await seedPromotion({ name: 'Cupom', code: 'PROMO10', isAutomatic: false, value: '10' });

    const withoutCode = await OrderService.priceCart({
      lines: [{ productId, quantity: 1 }],
      couponCodes: [],
      userId: null,
      toCep: '01000000',
      toState: 'SP',
    });
    expect(withoutCode.discount).toBe(0);

    const withCode = await OrderService.priceCart({
      lines: [{ productId, quantity: 1 }],
      couponCodes: ['promo10'],
      userId: null,
      toCep: '01000000',
      toState: 'SP',
    });
    expect(withCode.discount).toBe(5);
    expect(withCode.total).toBe(45);
  });

  it('prefers preSalePrice over regularPrice for the resolved batch', async () => {
    const productId = await seedProduct();
    await seedBatch(productId, { status: 'PRE_SALE', preSalePrice: '30.00', regularPrice: '50.00' });

    const result = await OrderService.priceCart({
      lines: [{ productId, quantity: 1 }],
      couponCodes: [],
      userId: null,
      toCep: '01000000',
      toState: 'SP',
    });

    expect(result.subtotal).toBe(30);
    expect(result.lines[0].unitPrice).toBe(30);
  });

  it('prices an ACTIVE batch at regularPrice even when a leftover preSalePrice is still set', async () => {
    const productId = await seedProduct();
    await seedBatch(productId, { status: 'ACTIVE', preSalePrice: '30.00', regularPrice: '50.00' });

    const result = await OrderService.priceCart({
      lines: [{ productId, quantity: 1 }],
      couponCodes: [],
      userId: null,
      toCep: '01000000',
      toState: 'SP',
    });

    expect(result.subtotal).toBe(50);
    expect(result.lines[0].unitPrice).toBe(50);
  });
});
