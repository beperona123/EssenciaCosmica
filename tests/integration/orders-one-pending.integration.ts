import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as orderPOST } from '@/app/api/orders/route';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { POST as cancelPOST } from '@/app/api/orders/[id]/cancel/route';
import { POST as webhookPOST } from '@/app/api/webhooks/payment-confirmation/route';
import { markMockChargePaid } from '@/services/payments/abacatepay.mock';
import { testCategoryId } from './fixtures/category';
import { abacatePayWebhookEvent, abacatePayWebhookRequest } from '../abacatepayWebhookEvent';

// The webhook route confirms each payment with AbacatePay before acting; the mock answers
// from the charges marked paid below, so no test reaches the real API.
process.env.MOCK_ABACATEPAY = '1';

const PASSWORD = 'Sup3r-S3cret!';
const SECRET = 'test-abacatepay-webhook-secret';
const originalSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.ABACATEPAY_WEBHOOK_SECRET;
  else process.env.ABACATEPAY_WEBHOOK_SECRET = originalSecret;
});

async function customer(): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `buyer-pending-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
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

type Buyer = Awaited<ReturnType<typeof customer>>;

function orderBody(buyer: Buyer, productId: string, quantity = 1) {
  return {
    addressId: buyer.addressId,
    couponCodes: [],
    lines: [{ productId, quantity }],
    shippingServiceId: 0,
  };
}

async function place(buyer: Buyer, productId: string, quantity = 1) {
  const body = orderBody(buyer, productId, quantity);
  const headers = { cookie: `accessToken=${buyer.token}`, 'content-type': 'application/json' };
  const quote = await quotePOST(
    new NextRequest('http://localhost/api/orders/quote', { method: 'POST', headers, body: JSON.stringify(body) }),
  );
  const expectedTotal = quote.status === 200 ? ((await quote.json()).data.total as number) : 0;
  return orderPOST(
    new NextRequest('http://localhost/api/orders', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, expectedTotal }),
    }),
  );
}

function cancel(token: string, orderId: string) {
  return cancelPOST(
    new NextRequest(`http://localhost/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: { cookie: `accessToken=${token}` },
    }),
    { params: Promise.resolve({ id: orderId }) },
  );
}

function webhook(orderId: string) {
  const request = abacatePayWebhookRequest(abacatePayWebhookEvent(orderId), SECRET);
  return webhookPOST(
    new NextRequest(`http://localhost/api/webhooks/payment-confirmation${request.query}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-secret': SECRET,
        'x-webhook-signature': request.headers['x-webhook-signature'],
      },
      body: request.rawBody,
    }),
  );
}

async function availableQuantity(batchId: string): Promise<number> {
  const batch = await db.orm.public.Batch.where({ id: batchId }).first();
  return batch?.availableQuantity ?? -1;
}

async function pendingOrdersOf(userId: string) {
  return db.orm.public.Order.where({ userId, status: 'AWAITING_PAYMENT' }).all();
}

describe('one order awaiting payment per account (DB integration)', () => {
  it('places the first order and refuses a second while it awaits payment, writing nothing', async () => {
    const buyer = await customer();
    const { productId, batchId } = await seedProduct(10);

    const first = await place(buyer, productId, 2);
    expect(first.status).toBe(201);
    const firstId = (await first.json()).data.id as string;
    // The deadline exists once the Pix charge was created; before that `payBy` is null.
    const payBy = new Date(Date.now() + 10 * 60_000);
    await db.orm.public.Order.where({ id: firstId }).update({ paymentExpiresAt: payBy, pixChargeId: `mock_${firstId}` });

    const second = await place(buyer, productId, 1);
    expect(second.status).toBe(409);
    const body = await second.json();
    expect(body.code).toBe('PENDING_ORDER_EXISTS');
    expect(body.details).toEqual({ orderId: firstId, total: expect.any(Number), payBy: payBy.toISOString() });
    // Only the allow-listed fields leave the server.
    expect(Object.keys(body.details).sort()).toEqual(['orderId', 'payBy', 'total']);

    expect(await pendingOrdersOf(buyer.userId)).toHaveLength(1);
    expect(await availableQuantity(batchId)).toBe(8);
  });

  it('lets another account order while the first one has a pending order', async () => {
    const a = await customer();
    const b = await customer();
    const { productId } = await seedProduct(10);

    expect((await place(a, productId)).status).toBe(201);
    expect((await place(b, productId)).status).toBe(201);
  });

  it('places exactly one of two simultaneous submissions from the same account', async () => {
    const buyer = await customer();
    const { productId, batchId } = await seedProduct(10);

    const results = await Promise.all([place(buyer, productId), place(buyer, productId)]);
    const statuses = results.map((r) => r.status).sort();

    expect(statuses).toEqual([201, 409]);
    expect(await pendingOrdersOf(buyer.userId)).toHaveLength(1);
    expect(await availableQuantity(batchId)).toBe(9);
  });

  it('is not blocked by a pending order whose Pix deadline already passed', async () => {
    const buyer = await customer();
    const { productId, batchId } = await seedProduct(10);

    const first = await place(buyer, productId);
    const firstId = (await first.json()).data.id as string;
    await db.orm.public.Order.where({ id: firstId }).update({
      paymentExpiresAt: new Date(Date.now() - 60_000),
      pixChargeId: `mock_${firstId}`,
    });

    const second = await place(buyer, productId);
    expect(second.status).toBe(201);

    const old = await db.orm.public.Order.where({ id: firstId }).first();
    expect(old?.status).toBe('CANCELLED');
    expect(await availableQuantity(batchId)).toBe(9);
  });

  it('is not blocked by a paid or cancelled earlier order', async () => {
    const buyer = await customer();
    const { productId } = await seedProduct(10);

    const first = await place(buyer, productId);
    const firstId = (await first.json()).data.id as string;
    expect((await cancel(buyer.token, firstId)).status).toBe(200);

    expect((await place(buyer, productId)).status).toBe(201);
  });
});

describe('POST /api/orders/[id]/cancel (DB integration)', () => {
  it('cancels the buyer\'s own pending order, returns the stock and records the customer actor', async () => {
    const buyer = await customer();
    const { productId, batchId } = await seedProduct(10);
    const created = await place(buyer, productId, 3);
    const orderId = (await created.json()).data.id as string;
    expect(await availableQuantity(batchId)).toBe(7);

    const res = await cancel(buyer.token, orderId);
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe('CANCELLED');

    expect(await availableQuantity(batchId)).toBe(10);
    const history = await db.orm.public.OrderStatusHistory.where({ orderId, status: 'CANCELLED' }).all();
    expect(history).toHaveLength(1);
    expect(history[0]?.actor).toBe('customer');
    expect(history[0]?.reason).toBe('Cancelado pelo cliente');
  });

  it('answers 404 for someone else\'s order and leaves it untouched', async () => {
    const owner = await customer();
    const intruder = await customer();
    const { productId } = await seedProduct(10);
    const orderId = ((await (await place(owner, productId)).json()).data.id) as string;

    const res = await cancel(intruder.token, orderId);
    expect(res.status).toBe(404);
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('requires a session', async () => {
    const res = await cancel('', crypto.randomUUID());
    expect(res.status).toBe(401);
  });

  it('refuses an order that is no longer awaiting payment with ORDER_NOT_CANCELLABLE', async () => {
    const buyer = await customer();
    const { productId } = await seedProduct(10);
    const orderId = ((await (await place(buyer, productId)).json()).data.id) as string;
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'PAYMENT_APPROVED' });

    const res = await cancel(buyer.token, orderId);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('ORDER_NOT_CANCELLABLE');
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('PAYMENT_APPROVED');
  });

  it('is idempotent: a double click cancels once and returns the stock once', async () => {
    const buyer = await customer();
    const { productId, batchId } = await seedProduct(10);
    const orderId = ((await (await place(buyer, productId, 2)).json()).data.id) as string;

    const [a, b] = await Promise.all([cancel(buyer.token, orderId), cancel(buyer.token, orderId)]);
    expect([a.status, b.status]).toEqual([200, 200]);

    expect(await availableQuantity(batchId)).toBe(10);
    const history = await db.orm.public.OrderStatusHistory.where({ orderId, status: 'CANCELLED' }).all();
    expect(history).toHaveLength(1);
  });
});

describe('a payment that arrives for a cancelled order (DB integration)', () => {
  async function cancelledOrderWithPaidCharge() {
    const buyer = await customer();
    const { productId } = await seedProduct(10);
    const orderId = ((await (await place(buyer, productId)).json()).data.id) as string;
    await db.orm.public.Order.where({ id: orderId }).update({ pixChargeId: `mock_${orderId}` });
    expect((await cancel(buyer.token, orderId)).status).toBe(200);
    await markMockChargePaid(`mock_${orderId}`);
    return orderId;
  }

  async function tasksFor(orderId: string) {
    return db.orm.public.AdminTask.where({ orderId, type: 'PAYMENT_ON_CANCELLED_ORDER' }).all();
  }

  it('opens one admin task, leaves the order cancelled and still answers 200', async () => {
    const orderId = await cancelledOrderWithPaidCharge();

    const res = await webhook(orderId);
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('CANCELLED');
    const tasks = await tasksFor(orderId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.status).toBe('OPEN');
  });

  it('opens a single task across redeliveries, even after it was resolved, and when they arrive together', async () => {
    const orderId = await cancelledOrderWithPaidCharge();

    await Promise.all([webhook(orderId), webhook(orderId), webhook(orderId)]);
    expect(await tasksFor(orderId)).toHaveLength(1);

    const [task] = await tasksFor(orderId);
    await db.orm.public.AdminTask.where({ id: task!.id }).update({ status: 'RESOLVED', resolvedAt: new Date() });
    expect((await webhook(orderId)).status).toBe(200);
    expect(await tasksFor(orderId)).toHaveLength(1);
  });

  it('opens no task when AbacatePay does not report the cancelled order\'s charge as paid', async () => {
    const buyer = await customer();
    const { productId } = await seedProduct(10);
    const orderId = ((await (await place(buyer, productId)).json()).data.id) as string;
    await db.orm.public.Order.where({ id: orderId }).update({ pixChargeId: `mock_${orderId}` });
    await cancel(buyer.token, orderId);

    const res = await webhook(orderId);
    expect(res.status).toBe(200);
    expect(await tasksFor(orderId)).toHaveLength(0);
  });
});
