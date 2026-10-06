import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as orderPOST } from '@/app/api/orders/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const VALID_CPF = '111.444.777-35';

/** A unique, check-digit-valid CPF per call — `User.cpf` is unique, and a test may create several customers. */
let cpfSeed = 0;
function generateCpf(): string {
  cpfSeed += 1;
  const base = String(100000000 + ((cpfSeed * 137) % 899999999)).padStart(9, '0').split('').map(Number);
  const checkDigit = (digits: number[]): number => {
    const length = digits.length;
    let sum = 0;
    for (let i = 0; i < length; i++) sum += digits[i] * (length + 1 - i);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  const d1 = checkDigit(base);
  const d2 = checkDigit([...base, d1]);
  return [...base, d1, d2].join('');
}

async function customer(opts: { cpf?: string | null; phone?: string | null } = {}): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `buyer-order-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    // Default to a valid (unique — User.cpf is unique) CPF and a phone already
    // on file, so tests not focused on either flow don't need to supply one.
    cpf: opts.cpf === undefined ? generateCpf() : opts.cpf,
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
