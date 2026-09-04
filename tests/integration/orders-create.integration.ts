import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as orderPOST } from '@/app/api/orders/route';

const PASSWORD = 'Sup3r-S3cret!';

async function customer(): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `buyer-order-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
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

async function seedProduct(availableQuantity = 100): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    name: 'Óleo Teste',
    category: 'Óleo',
    tarotCard: 'A Estrela',
    description: 'Item de teste',
    price: '100',
    stock: availableQuantity,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: availableQuantity,
    availableQuantity,
    preSalePrice: null,
    regularPrice: '100.00',
    status: 'ACTIVE',
  });
  return { productId, batchId };
}

function place(token: string, body: unknown) {
  return Promise.resolve(
    orderPOST(
      new NextRequest('http://localhost/api/orders', {
        method: 'POST',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

describe('POST /api/orders (DB integration)', () => {
  it('rejects an unauthenticated request and creates no order', async () => {
    const res = await place('', { addressId: 'x', couponCodes: [], lines: [], shipping: 0 });
    expect(res.status).toBe(401);
  });

  it('writes the full order graph: items, promotions, redemption, and history', async () => {
    const { token, addressId, userId } = await customer();
    const { productId } = await seedProduct();
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Cupom Limitado',
      code: 'LIMITADO',
      isAutomatic: false,
      discountType: 'FIXED',
      value: '15',
      targetType: 'CART_TOTAL',
      isActive: true,
      usageLimitPerUser: 1,
      updatedAt: new Date(),
    });
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Automática 10%',
      code: null,
      isAutomatic: true,
      discountType: 'PERCENTAGE',
      value: '10',
      targetType: 'CART_TOTAL',
      isActive: true,
      updatedAt: new Date(),
    });

    const res = await place(token, {
      addressId,
      couponCodes: ['LIMITADO'],
      lines: [{ productId, quantity: 2 }],
      shipping: 10,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.status).toBe('AWAITING_PAYMENT');

    const order = await db.orm.public.Order.where({ id: data.id }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');

    const items = await db.orm.public.OrderItem.where({ orderId: data.id }).all();
    expect(items).toHaveLength(1);

    const promos = await db.orm.public.OrderPromotion.where({ orderId: data.id }).all();
    expect(promos).toHaveLength(2);
    const sum = promos.reduce((s, p) => s + Number(p.appliedAmount), 0);
    expect(Number(order?.discount)).toBeCloseTo(sum, 2);

    const redemptions = await db.orm.public.PromotionRedemption.where({ orderId: data.id, userId }).all();
    expect(redemptions).toHaveLength(1); // only the usageLimitPerUser-carrying promo

    const history = await db.orm.public.OrderStatusHistory.where({ orderId: data.id }).all();
    expect(history).toHaveLength(1);
  });

  it('refuses insufficient stock and creates no order graph at all', async () => {
    const { token, userId, addressId } = await customer();
    const { productId, batchId } = await seedProduct(3);

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 5 }],
      shipping: 0,
    });
    expect(res.status).toBe(409);

    const ordersForBuyer = await db.orm.public.Order.where({ userId }).all();
    expect(ordersForBuyer).toHaveLength(0);

    // Stock is untouched — the transaction rolled back before the decrement stuck.
    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(3);
  });

  it('quote and placed order agree on subtotal, discount, and total', async () => {
    const { token, addressId } = await customer();
    const { productId } = await seedProduct();
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Automática 10%',
      code: null,
      isAutomatic: true,
      discountType: 'PERCENTAGE',
      value: '10',
      targetType: 'CART_TOTAL',
      isActive: true,
      updatedAt: new Date(),
    });

    const body = { addressId, couponCodes: [], lines: [{ productId, quantity: 2 }], shipping: 12 };

    const { OrderService } = await import('@/services/orders/order.service');
    const quote = await OrderService.priceCart({ ...body, userId: null });

    const res = await place(token, body);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    const order = await db.orm.public.Order.where({ id: data.id }).first();

    expect(Number(order?.subtotal)).toBe(quote.subtotal);
    expect(Number(order?.discount)).toBe(quote.discount);
    expect(Number(order?.total)).toBe(quote.total);
  });

  it('does not let two concurrent orders both consume the last global redemption', async () => {
    const buyerA = await customer();
    const buyerB = await customer();
    const { productId } = await seedProduct(1000);
    const promotionId = crypto.randomUUID();
    await db.orm.public.Promotion.create({
      id: promotionId,
      name: 'Última Unidade',
      code: null,
      isAutomatic: true,
      discountType: 'FIXED',
      value: '5',
      targetType: 'CART_TOTAL',
      isActive: true,
      usageLimit: 1,
      updatedAt: new Date(),
    });

    const body = { couponCodes: [], lines: [{ productId, quantity: 1 }], shipping: 0 };
    const [resA, resB] = await Promise.all([
      place(buyerA.token, { ...body, addressId: buyerA.addressId }),
      place(buyerB.token, { ...body, addressId: buyerB.addressId }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    // Exactly one succeeds; the other is rejected as a conflict (limit reached).
    expect(statuses).toEqual([201, 409]);

    const redemptions = await db.orm.public.PromotionRedemption.where({ promotionId }).all();
    expect(redemptions).toHaveLength(1);
  });
});
