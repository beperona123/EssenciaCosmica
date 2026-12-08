import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as orderPOST } from '@/app/api/orders/route';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const VALID_CPF = '111.444.777-35';
const NORMALIZED_CPF = '11144477735';

async function customer(opts: { cpf?: string | null; phone?: string | null } = {}): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `buyer-order-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    cpf: opts.cpf === undefined ? NORMALIZED_CPF : opts.cpf,
    phone: opts.phone === undefined ? '11999999999' : opts.phone,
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
    slug: `slug-${productId}`,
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

/**
 * What the checkout does before paying: quote the cart and submit the total it
 * showed (`expectedTotal`). A body that already names one is sent as is (the
 * stale-total tests); when the quote itself is refused, `0` is sent so the
 * order route still reports the refusal under test (stock, validation, ...).
 */
async function withConfirmedTotal(token: string, body: unknown): Promise<unknown> {
  const fields = body as Record<string, unknown>;
  if (!token || 'expectedTotal' in fields) return body;
  const res = await quotePOST(
    new NextRequest('http://localhost/api/orders/quote', {
      method: 'POST',
      headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  const expectedTotal = res.status === 200 ? ((await res.json()).data.total as number) : 0;
  return { ...fields, expectedTotal };
}

async function place(token: string, body: unknown) {
  return orderPOST(
    new NextRequest('http://localhost/api/orders', {
      method: 'POST',
      headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(await withConfirmedTotal(token, body)),
    }),
  );
}

describe('POST /api/orders (DB integration)', () => {
  it('rejects an unauthenticated request and creates no order', async () => {
    const res = await place('', { addressId: 'x', couponCodes: [], lines: [], shippingServiceId: 0 });
    expect(res.status).toBe(401);
  });

  it('writes the full order graph: items, promotions, redemption, history, ShippingQuote, and OrderShippingAddress', async () => {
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
      shippingServiceId: 0,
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

    // No physical dims seeded on the product, so the quote falls back to the
    // flat rate (no active ShippingRule either → price 0) — the point here is
    // that the row exists, is linked, and its price matches Order.shipping.
    const shippingQuote = await db.orm.public.ShippingQuote.where({ orderId: data.id }).first();
    expect(shippingQuote).not.toBeNull();
    expect(shippingQuote?.source).toBe('FLAT_RULE_FALLBACK');
    expect(shippingQuote?.isEstimated).toBe(true);
    expect(Number(shippingQuote?.price)).toBe(Number(order?.shipping));
    expect(order?.shippingQuoteId).toBe(shippingQuote?.id);
    expect(order?.freightEstimated).toBe(true);

    const shippingAddress = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(shippingAddress).not.toBeNull();
    expect(shippingAddress?.cep).toBe('01000-000');
    expect(shippingAddress?.sourceAddressId).toBe(addressId);
    const buyer = await db.orm.public.User.where({ id: userId }).first();
    expect(shippingAddress?.recipientCpf).toBe(buyer?.cpf);
  });

  it('stores an 11-digit recipientCpf even when the customer has a masked CPF on file', async () => {
    const { token, addressId } = await customer({ cpf: VALID_CPF });
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();

    const shippingAddress = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(shippingAddress?.recipientCpf).toBe(NORMALIZED_CPF);
  });

  it('ignores a client-supplied shipping amount in the body', async () => {
    const { token, addressId } = await customer();
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
      shipping: 999999,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    const order = await db.orm.public.Order.where({ id: data.id }).first();
    expect(Number(order?.shipping)).toBeLessThan(1000);
  });

  it('rejects a buyer with no CPF on file who supplies none in the body', async () => {
    const { token, addressId } = await customer({ cpf: null });
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(400);

    const orders = await db.orm.public.Order.all();
    expect(orders).toHaveLength(0);
  });

  it('rejects a buyer with no phone on file and creates no order', async () => {
    const { token, addressId } = await customer({ phone: null });
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(400);

    const orders = await db.orm.public.Order.all();
    expect(orders).toHaveLength(0);
  });

  it('places an order normally when a phone is on file', async () => {
    const { token, addressId } = await customer({ phone: '11988887777' });
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(201);
  });

  it('persists a supplied CPF to User.cpf and the OrderShippingAddress snapshot', async () => {
    const { token, addressId, userId } = await customer({ cpf: null });
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
      cpf: VALID_CPF,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();

    const user = await db.orm.public.User.where({ id: userId }).first();
    expect(user?.cpf).toBe(VALID_CPF.replace(/\D/g, ''));

    const shippingAddress = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(shippingAddress?.recipientCpf).toBe(VALID_CPF.replace(/\D/g, ''));
  });

  it("leaves a placed order's address snapshot unchanged when the source address is edited afterwards", async () => {
    const { token, addressId } = await customer();
    const { productId } = await seedProduct();

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();

    await db.orm.public.Address.where({ id: addressId }).update({ street: 'Rua Nova', number: '999' });

    const shippingAddress = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(shippingAddress?.street).toBe('Rua Teste');
    expect(shippingAddress?.number).toBe('100');
  });

  it('refuses insufficient stock and creates no order graph at all', async () => {
    const { token, userId, addressId } = await customer();
    const { productId, batchId } = await seedProduct(3);

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 5 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(409);

    const ordersForBuyer = await db.orm.public.Order.where({ userId }).all();
    expect(ordersForBuyer).toHaveLength(0);

    // Stock is untouched — the transaction rolled back before the decrement stuck.
    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(3);
  });

  it('quote and placed order agree on subtotal, discount, shipping, and total', async () => {
    const { token, addressId, userId } = await customer();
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

    const body = { addressId, couponCodes: [], lines: [{ productId, quantity: 2 }], shippingServiceId: 0 };

    const { OrderService } = await import('@/services/orders/order.service');
    const address = await OrderService.getOwnedAddress(userId, addressId);
    const quote = await OrderService.priceCart({
      lines: body.lines,
      couponCodes: body.couponCodes,
      userId: null,
      toCep: address.cep,
      toState: address.state,
      shippingServiceId: body.shippingServiceId,
    });

    const res = await place(token, body);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    const order = await db.orm.public.Order.where({ id: data.id }).first();

    expect(Number(order?.subtotal)).toBe(quote.subtotal);
    expect(Number(order?.discount)).toBe(quote.discount);
    expect(Number(order?.shipping)).toBe(quote.shipping);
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

    const body = { couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 };
    const [resA, resB] = await Promise.all([
      place(buyerA.token, { ...body, addressId: buyerA.addressId }),
      place(buyerB.token, { ...body, addressId: buyerB.addressId }),
    ]);

    // Two valid outcomes, depending on timing: both priced the promotion
    // before either committed (one wins, the other gets 409), or the second
    // was priced after the first committed and simply placed without the
    // exhausted automatic promotion (201, no discount). Either way the limit
    // holds: exactly one order carries the discount and one redemption exists.
    const statuses = [resA.status, resB.status].sort();
    expect([[201, 409], [201, 201]]).toContainEqual(statuses);

    const redemptions = await db.orm.public.PromotionRedemption.where({ promotionId }).all();
    expect(redemptions).toHaveLength(1);

    const discounted = (await db.orm.public.Order.all()).filter((o) => Number(o.discount) > 0);
    expect(discounted).toHaveLength(1);
  });
});

describe('POST /api/orders — the confirmed total (fix-cart-reprices-after-batch-launch)', () => {
  /** A pre-sale batch (R$ 80) that launches (R$ 100) between the quote and the order. */
  async function seedPreSale(): Promise<{ productId: string; batchId: string; launch: () => Promise<void> }> {
    const { productId, batchId } = await seedProduct(50);
    await db.orm.public.Batch.where({ id: batchId }).update({ status: 'PRE_SALE', preSalePrice: '80.00' });
    return {
      productId,
      batchId,
      launch: async () => {
        await db.orm.public.Batch.where({ id: batchId }).update({ status: 'ACTIVE' });
      },
    };
  }

  const bodyFor = (addressId: string, productId: string) => ({
    addressId,
    couponCodes: [],
    lines: [{ productId, quantity: 1 }],
    shippingServiceId: 0,
  });

  async function quotedTotal(token: string, body: unknown): Promise<number> {
    return (await withConfirmedTotal(token, body) as { expectedTotal: number }).expectedTotal;
  }

  it('refuses a total confirmed before the launch: 409 PRICE_CHANGED with the new quote, nothing written, stock untouched', async () => {
    const { token, addressId } = await customer();
    const { productId, batchId, launch } = await seedPreSale();
    const body = bodyFor(addressId, productId);
    const oldTotal = await quotedTotal(token, body);

    await launch();
    const res = await place(token, { ...body, expectedTotal: oldTotal });

    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.code).toBe('PRICE_CHANGED');
    expect(json.error).toBe('O preço mudou. Confira o novo total antes de pagar.');
    expect(json.details.quote.total).toBeGreaterThan(oldTotal);
    expect(json.details.quote.lines[0].unitPrice).toBe(100);
    const items = await db.orm.public.OrderItem.where({ productId }).all();
    expect(items).toHaveLength(0);
    expect((await db.orm.public.Batch.where({ id: batchId }).first())?.availableQuantity).toBe(50);
  });

  it('creates the order at the refreshed total once the buyer confirms it', async () => {
    const { token, addressId } = await customer();
    const { productId, launch } = await seedPreSale();
    const body = bodyFor(addressId, productId);
    const oldTotal = await quotedTotal(token, body);
    await launch();

    const refused = await place(token, { ...body, expectedTotal: oldTotal });
    const newTotal = (await refused.json()).details.quote.total as number;
    const res = await place(token, { ...body, expectedTotal: newTotal });

    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(Number((await db.orm.public.Order.where({ id: data.id }).first())?.total)).toBe(newTotal);
  });

  it('two tabs: the old-total request is refused and the new-total request creates exactly one order', async () => {
    const { token, addressId } = await customer();
    const { productId, launch } = await seedPreSale();
    const body = bodyFor(addressId, productId);
    const oldTotal = await quotedTotal(token, body);
    await launch();
    const newTotal = await quotedTotal(token, body);

    const [stale, fresh] = await Promise.all([
      place(token, { ...body, expectedTotal: oldTotal }),
      place(token, { ...body, expectedTotal: newTotal }),
    ]);

    expect(stale.status).toBe(409);
    expect(fresh.status).toBe(201);
    expect(await db.orm.public.OrderItem.where({ productId }).all()).toHaveLength(1);
  });
});

describe('POST /api/orders — five units per product (fix-cart-reservation-hoarding)', () => {
  it('refuses six units of one product: 422 PRODUCT_LIMIT_EXCEEDED, no order, stock untouched', async () => {
    const { token, userId, addressId } = await customer();
    const { productId, batchId } = await seedProduct(40);

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 6 }],
      shippingServiceId: 0,
    });

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      code: 'PRODUCT_LIMIT_EXCEEDED',
      error: expect.stringContaining('5'),
    });
    expect(await db.orm.public.Order.where({ userId }).all()).toHaveLength(0);
    expect((await db.orm.public.Batch.where({ id: batchId }).first())?.availableQuantity).toBe(40);
  });

  it('adds the lines of the same product together: 3 + 3 is refused the same way', async () => {
    const { token, userId, addressId } = await customer();
    const { productId } = await seedProduct(40);

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [
        { productId, quantity: 3 },
        { productId, quantity: 3 },
      ],
      shippingServiceId: 0,
    });

    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe('PRODUCT_LIMIT_EXCEEDED');
    expect(await db.orm.public.Order.where({ userId }).all()).toHaveLength(0);
  });

  it('places an order of exactly five units', async () => {
    const { token, userId, addressId } = await customer();
    const { productId, batchId } = await seedProduct(40);

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 5 }],
      shippingServiceId: 0,
    });

    expect(res.status).toBe(201);
    expect(await db.orm.public.Order.where({ userId }).all()).toHaveLength(1);
    expect((await db.orm.public.Batch.where({ id: batchId }).first())?.availableQuantity).toBe(35);
  });

  it('applies the ceiling per product: five of one and five of another is fine', async () => {
    const { token, addressId } = await customer();
    const a = await seedProduct(40);
    const b = await seedProduct(40);

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [
        { productId: a.productId, quantity: 5 },
        { productId: b.productId, quantity: 5 },
      ],
      shippingServiceId: 0,
    });

    expect(res.status).toBe(201);
  });

  it('persists OrderShippingAddress.ibge from Address.ibge or falls back to CepService lookup', async () => {
    const { token, userId, addressId } = await customer();
    const { productId } = await seedProduct();
    await db.orm.public.Address.where({ id: addressId }).update({ ibge: '3550308' });

    const res = await place(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    const firstSnapshot = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(firstSnapshot?.ibge).toBe('3550308');

    await db.orm.public.Order.where({ id: data.id }).update({ status: 'CANCELLED', updatedAt: new Date() });
    const fallbackAddrId = crypto.randomUUID();
    await db.orm.public.Address.create({
      id: fallbackAddrId,
      userId,
      cep: '01310100',
      street: 'Avenida Paulista',
      number: '1000',
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      ibge: null,
      isMain: false,
    });

    const fallbackRes = await place(token, {
      addressId: fallbackAddrId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });
    expect(fallbackRes.status).toBe(201);
    const fallbackBody = await fallbackRes.json();
    const fallbackSnapshot = await db.orm.public.OrderShippingAddress.where({ orderId: fallbackBody.data.id }).first();
    expect(fallbackSnapshot?.ibge).toBe('3550308');
  });
});

describe('POST /api/orders — malformed JSON body (fix-api-malformed-json-400)', () => {
  it('returns 400 VALIDATION_ERROR with pt-BR copy when the request body is not valid JSON', async () => {
    const { token } = await customer();

    const res = await orderPOST(
      new NextRequest('http://localhost/api/orders', {
        method: 'POST',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: '{invalid-json',
      }),
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Corpo da requisição inválido.',
      code: 'VALIDATION_ERROR',
    });
  });
});

describe('POST /api/orders — concurrent SERIALIZABLE checkouts on one batch (fix-create-order-serialization-retry)', () => {
  it('completes or returns a typed retryable/business response for 6 concurrent buyers, never HTTP 500', async () => {
    const buyers = await Promise.all(Array.from({ length: 6 }, () => customer()));
    const { productId, batchId } = await seedProduct(10);

    const payloads = await Promise.all(
      buyers.map(async (b) => ({
        token: b.token,
        body: await withConfirmedTotal(b.token, {
          addressId: b.addressId,
          couponCodes: [],
          lines: [{ productId, quantity: 1 }],
          shippingServiceId: 0,
        }),
      })),
    );

    const responses = await Promise.all(
      payloads.map(({ token, body }) =>
        orderPOST(
          new NextRequest('http://localhost/api/orders', {
            method: 'POST',
            headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }),
        ),
      ),
    );

    const bodies = await Promise.all(
      responses.map(async (res) => ({ status: res.status, json: await res.json() })),
    );

    for (const { status, json } of bodies) {
      expect(status).not.toBe(500);
      expect([201, 409, 503]).toContain(status);
      if (status === 503) {
        expect(json.code).toBe('SERVICE_UNAVAILABLE');
      }
    }

    const createdCount = bodies.filter((b) => b.status === 201).length;
    expect(createdCount).toBeGreaterThanOrEqual(1);
    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(10 - createdCount);
  });
});

describe('POST /api/orders — client Idempotency-Key (payment-idempotency)', () => {
  async function placeWithKey(token: string, body: unknown, key?: string) {
    const confirmed = await withConfirmedTotal(token, body);
    const headers: Record<string, string> = {
      cookie: `accessToken=${token}`,
      'content-type': 'application/json',
    };
    if (key !== undefined) headers['idempotency-key'] = key;
    return orderPOST(
      new NextRequest('http://localhost/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify(confirmed),
      }),
    );
  }

  it('replays the first 201 response on sequential repeats, creating one order and decrementing stock once', async () => {
    const { userId, token, addressId } = await customer();
    const { productId, batchId } = await seedProduct(10);
    const key = crypto.randomUUID();
    const payload = { addressId, couponCodes: [], lines: [{ productId, quantity: 2 }], shippingServiceId: 0 };

    const first = await placeWithKey(token, payload, key);
    expect(first.status).toBe(201);
    const firstJson = await first.json();
    expect(firstJson.data).not.toHaveProperty('pixIdempotencyKey');

    const storedOrder = await db.orm.public.Order.where({ id: firstJson.data.id }).first();
    expect(storedOrder?.pixIdempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);

    const second = await placeWithKey(token, payload, key);
    expect(second.status).toBe(201);
    expect(second.headers.get('Idempotency-Replayed')).toBe('true');
    const secondJson = await second.json();
    expect(secondJson.data.id).toBe(firstJson.data.id);

    const orders = await db.orm.public.Order.where({ userId }).all();
    expect(orders).toHaveLength(1);
    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(8);
  });

  it('deduplicates concurrent requests with the same key and body', async () => {
    const { userId, token, addressId } = await customer();
    const { productId, batchId } = await seedProduct(10);
    const key = crypto.randomUUID();
    const confirmed = await withConfirmedTotal(token, {
      addressId,
      couponCodes: [],
      lines: [{ productId, quantity: 1 }],
      shippingServiceId: 0,
    });

    const send = () =>
      orderPOST(
        new NextRequest('http://localhost/api/orders', {
          method: 'POST',
          headers: {
            cookie: `accessToken=${token}`,
            'content-type': 'application/json',
            'idempotency-key': key,
          },
          body: JSON.stringify(confirmed),
        }),
      );

    const responses = await Promise.all([send(), send(), send()]);
    const statuses = responses.map((r) => r.status);
    expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);
    expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);

    const orders = await db.orm.public.Order.where({ userId }).all();
    expect(orders).toHaveLength(1);
    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(9);
  });

  it('refuses the same key with a different body with 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { token, addressId } = await customer();
    const { productId } = await seedProduct(10);
    const key = crypto.randomUUID();

    const first = await placeWithKey(
      token,
      { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
      key,
    );
    expect(first.status).toBe(201);

    const second = await placeWithKey(
      token,
      { addressId, couponCodes: [], lines: [{ productId, quantity: 2 }], shippingServiceId: 0 },
      key,
    );
    expect(second.status).toBe(409);
    const json = await second.json();
    expect(json.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses a malformed Idempotency-Key with 400 and creates no order', async () => {
    const { userId, token, addressId } = await customer();
    const { productId } = await seedProduct(10);

    const res = await placeWithKey(
      token,
      { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
      'not-a-uuid',
    );
    expect(res.status).toBe(400);
    expect(await db.orm.public.Order.where({ userId }).all()).toHaveLength(0);
  });

  it('isolates the same Idempotency-Key across two different buyers', async () => {
    const buyerA = await customer();
    const buyerB = await customer();
    const { productId } = await seedProduct(10);
    const key = crypto.randomUUID();

    const resA = await placeWithKey(
      buyerA.token,
      { addressId: buyerA.addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
      key,
    );
    const resB = await placeWithKey(
      buyerB.token,
      { addressId: buyerB.addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
      key,
    );

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);
    const orderA = (await resA.json()).data;
    const orderB = (await resB.json()).data;
    expect(orderA.id).not.toBe(orderB.id);
  });

  it('treats an expired key (>24h) as new and allows retrying after a failed attempt', async () => {
    const { userId, token, addressId } = await customer();
    const { productId } = await seedProduct(10);
    const key = crypto.randomUUID();

    // Failed attempt (wrong expectedTotal -> 409 PRICE_CHANGED) must release the key.
    const failed = await placeWithKey(
      token,
      { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0, expectedTotal: 1 },
      key,
    );
    expect(failed.status).toBe(409);

    // Retry with same key and valid total succeeds.
    const succeeded = await placeWithKey(
      token,
      { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
      key,
    );
    expect(succeeded.status).toBe(201);

    // Backdate expiresAt so the key is expired (>24h), cancel the order, and reuse the key.
    await db.orm.public.IdempotencyKey.where({ userId, key }).update({
      expiresAt: new Date(Date.now() - 60_000),
    });
    const firstOrderId = (await succeeded.json()).data.id;
    await db.orm.public.Order.where({ id: firstOrderId }).update({ status: 'CANCELLED' });

    const afterExpiry = await placeWithKey(
      token,
      { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
      key,
    );
    expect(afterExpiry.status).toBe(201);
    expect(afterExpiry.headers.get('Idempotency-Replayed')).toBeNull();
    expect((await afterExpiry.json()).data.id).not.toBe(firstOrderId);
  });
});


