import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { OrderService } from '@/services/orders/order.service';
import { PromotionService } from '@/services/promotions/promotion.service';
import { POST as orderPOST } from '@/app/api/orders/route';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { testCategoryId } from './fixtures/category';

// Contract: `promotions-enforcement` "Redemptions are recorded for limit enforcement":
// a redemption counts toward the limits only while its order is not CANCELLED.

const PASSWORD = 'Sup3r-S3cret!';
const COUPON = 'ULTIMO1';

async function customer(): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `coupon-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Cupom',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    cpf: '11144477735',
    phone: '11999999999',
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  const address = await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId: user.id,
    cep: '01000-000',
    street: 'Rua Teste',
    number: '100',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  });
  return { userId: user.id, token: accessToken, addressId: address.id };
}

async function seedProduct(stock: number): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: 'Produto Cupom',
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'O Sol',
    description: 'teste',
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
    stock,
    updatedAt: new Date(),
  });
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: stock,
    availableQuantity: stock,
    preSalePrice: null,
    regularPrice: '100.00',
    status: 'ACTIVE',
  });
  return productId;
}

async function seedCoupon(over: { usageLimit?: number | null; usageLimitPerUser?: number | null } = {}) {
  const code = `${COUPON}${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const id = crypto.randomUUID();
  await db.orm.public.Promotion.create({
    id,
    name: 'Cupom limitado',
    code,
    isAutomatic: false,
    discountType: 'PERCENTAGE',
    value: '10',
    targetType: 'CART_TOTAL',
    usageLimit: over.usageLimit === undefined ? 1 : over.usageLimit,
    usageLimitPerUser: over.usageLimitPerUser ?? null,
    isActive: true,
    updatedAt: new Date(),
  });
  return { id, code };
}

type Buyer = Awaited<ReturnType<typeof customer>>;

function body(buyer: Buyer, productId: string, code: string) {
  return {
    addressId: buyer.addressId,
    couponCodes: [code],
    lines: [{ productId, quantity: 1 }],
    shippingServiceId: 0,
  };
}

async function quote(buyer: Buyer, productId: string, code: string): Promise<number> {
  const res = await quotePOST(
    new NextRequest('http://localhost/api/orders/quote', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `accessToken=${buyer.token}` },
      body: JSON.stringify(body(buyer, productId, code)),
    }),
  );
  expect(res.status).toBe(200);
  return (await res.json()).data.total as number;
}

function submit(buyer: Buyer, productId: string, code: string, expectedTotal: number) {
  return orderPOST(
    new NextRequest('http://localhost/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `accessToken=${buyer.token}` },
      body: JSON.stringify({ ...body(buyer, productId, code), expectedTotal }),
    }),
  );
}

async function placeOrder(buyer: Buyer, productId: string, code: string) {
  return submit(buyer, productId, code, await quote(buyer, productId, code));
}

async function evaluate(buyer: Buyer, productId: string, code: string) {
  return PromotionService.evaluate({
    lines: [{ productId, unitPrice: 100, quantity: 1 }],
    userId: buyer.userId,
    enteredCodes: [code],
  });
}

async function liveRedemptions(promotionId: string): Promise<number> {
  const rows = await db.orm.public.PromotionRedemption.where({ promotionId }).all();
  let live = 0;
  for (const row of rows) {
    const order = await db.orm.public.Order.where({ id: row.orderId }).first();
    if (order && order.status !== 'CANCELLED') live += 1;
  }
  return live;
}

async function cancel(orderId: string, actor: 'system' | 'admin') {
  await OrderService.cancelOrder(orderId, 'teste', { actor, actorUserId: actor === 'admin' ? 'admin-1' : undefined });
}

describe('promotion redemption lifecycle (integration)', () => {
  it('reserves the last use while the order awaits payment', async () => {
    const { id, code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const a = await customer();
    const b = await customer();

    const res = await placeOrder(a, productId, code);
    expect(res.status).toBe(201);

    expect((await evaluate(b, productId, code)).applied).toEqual([]);
    expect(await liveRedemptions(id)).toBe(1);
  });

  it('gives the use back when the order is cancelled for non-payment', async () => {
    const { code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const a = await customer();
    const b = await customer();

    const created = await placeOrder(a, productId, code);
    expect(created.status).toBe(201);
    const orderId = (await created.json()).data.id as string;
    await cancel(orderId, 'system');

    expect((await evaluate(b, productId, code)).applied).toHaveLength(1);
    const second = await placeOrder(b, productId, code);
    expect(second.status).toBe(201);
    const secondOrder = await db.orm.public.Order.where({ id: (await second.json()).data.id }).first();
    expect(Number(secondOrder!.discount)).toBe(10);
  });

  it('gives the use back when an admin cancels a paid order', async () => {
    const { id, code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const a = await customer();
    const b = await customer();

    const created = await placeOrder(a, productId, code);
    const orderId = (await created.json()).data.id as string;
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'PAYMENT_APPROVED' });
    expect(await liveRedemptions(id)).toBe(1);
    await cancel(orderId, 'admin');

    expect(await liveRedemptions(id)).toBe(0);
    expect((await evaluate(b, productId, code)).applied).toHaveLength(1);
  });

  it('gives a per-user use back to the same buyer after the order is cancelled', async () => {
    const { code } = await seedCoupon({ usageLimit: null, usageLimitPerUser: 1 });
    const productId = await seedProduct(10);
    const a = await customer();

    const first = await placeOrder(a, productId, code);
    const orderId = (await first.json()).data.id as string;
    await cancel(orderId, 'system');

    expect((await evaluate(a, productId, code)).applied).toHaveLength(1);
  });

  it('keeps the use consumed once the order is paid', async () => {
    const { id, code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const a = await customer();
    const b = await customer();

    const created = await placeOrder(a, productId, code);
    const orderId = (await created.json()).data.id as string;
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'PAYMENT_APPROVED' });

    expect((await evaluate(b, productId, code)).applied).toEqual([]);
    expect(await liveRedemptions(id)).toBe(1);
  });

  it('refuses the last use at persistence when a stale quote still shows the coupon', async () => {
    const { id, code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const a = await customer();
    const b = await customer();

    const staleTotal = await quote(b, productId, code); // b sees the coupon, then a takes it
    expect((await placeOrder(a, productId, code)).status).toBe(201);

    const res = await submit(b, productId, code, staleTotal);
    expect(res.status).not.toBe(201);
    expect(await liveRedemptions(id)).toBe(1);
  });

  it('lets exactly one of two simultaneous buyers take the last use after a cancelled redemption', async () => {
    const { id, code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const first = await customer();
    const b = await customer();
    const c = await customer();

    const burned = await placeOrder(first, productId, code);
    await cancel((await burned.json()).data.id as string, 'system');

    const [totalB, totalC] = [await quote(b, productId, code), await quote(c, productId, code)];
    const results = await Promise.all([submit(b, productId, code, totalB), submit(c, productId, code, totalC)]);

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await liveRedemptions(id)).toBe(1);
  });

  it('confirms payment for an order whose coupon use was reserved, even after the limit is gone', async () => {
    const { id, code } = await seedCoupon({ usageLimit: 1 });
    const productId = await seedProduct(10);
    const a = await customer();

    const created = await placeOrder(a, productId, code);
    const orderId = (await created.json()).data.id as string;
    await db.orm.public.Promotion.where({ id }).update({ usageLimit: 0 });

    await OrderService.confirmPayment(orderId);
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(Number(order!.discount)).toBe(10);
  });
});
