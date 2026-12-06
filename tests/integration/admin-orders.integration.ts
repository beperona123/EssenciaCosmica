import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { OrderStatus } from '@/lib/constants/order-status';
import { testCategoryId } from './fixtures/category';
import { asLogged, waitUntil } from './fixtures/waitUntil';
import {
  GET as orderDetailGET,
  PATCH as orderPATCH,
} from '@/app/api/admin/orders/[id]/route';
import { POST as orderReprocessPOST } from '@/app/api/admin/orders/[id]/reprocess/route';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
  process.env.MOCK_SUPERFRETE = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
  delete process.env.MOCK_SUPERFRETE;
});

async function adminToken(): Promise<string> {
  const email = `admin-orders-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Orders Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedCustomer(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email: `c-${id}@test.com`,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  return id;
}

async function seedOrder(status: OrderStatus): Promise<string> {
  const id = crypto.randomUUID();
  const userId = await seedCustomer();
  await db.orm.public.Order.create({
    id,
    userId,
    status,
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    updatedAt: new Date(),
  });
  return id;
}

async function addOrderPromotion(
  orderId: string,
  over: {
    name?: string;
    code?: string | null;
    discountType?: 'PERCENTAGE' | 'FIXED';
    value?: string;
    targetType?: 'CART_TOTAL' | 'SPECIFIC_PRODUCT';
    appliedAmount?: string;
    createdAt?: Date;
  } = {},
): Promise<void> {
  await db.orm.public.OrderPromotion.create({
    id: crypto.randomUUID(),
    orderId,
    promotionId: null,
    code: over.code ?? null,
    name: over.name ?? 'Promo',
    discountType: over.discountType ?? 'PERCENTAGE',
    value: over.value ?? '10',
    targetType: over.targetType ?? 'CART_TOTAL',
    appliedAmount: over.appliedAmount ?? '10.00',
    createdAt: over.createdAt ?? new Date(),
  });
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function patch(token: string, id: string, body: unknown) {
  return Promise.resolve(
    orderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${id}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      params(id),
    ),
  );
}

function detail(token: string, id: string) {
  return Promise.resolve(
    orderDetailGET(
      new NextRequest(`http://localhost/api/admin/orders/${id}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      params(id),
    ),
  );
}

async function seedFiscalDocument(orderId: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.FiscalDocument.create({
    id,
    orderId,
    ref: `pedido-${orderId}`,
    status: 'AUTHORIZED',
    chave: `chave-${orderId}`,
    protocolo: `prot-${orderId}`,
    authorizedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return id;
}

async function seedShipment(orderId: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Shipment.create({
    id,
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: 'LABEL_PURCHASED',
    provider: 'superfrete',
    superfreteOrderId: `sf-order-${id}`,
    toName: 'Cliente Teste',
    toCep: '20040020',
    toStreet: 'Rua Teste',
    toNumber: '10',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return id;
}

async function historyFor(orderId: string) {
  const rows = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
  return [...rows].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

describe('PATCH /api/admin/orders/[id] (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const id = await seedOrder('PAYMENT_APPROVED');
    const res = await orderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'SEPARATING' }),
      }),
      params(id),
    );
    expect(res.status).toBe(401);
  });

  it('applies an allowed fulfilment transition and appends a history row', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');

    const res = await patch(token, id, { status: 'SEPARATING' });
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id }).first();
    expect(order?.status).toBe('SEPARATING');

    const history = await historyFor(id);
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe('SEPARATING');

    // A second accepted change appends without touching the prior row.
    // (Leaving separation is "Despachei por fora"'s job — manual-fulfilment D5.)
    const firstRowId = history[0].id;
    const res2 = await patch(token, id, { status: 'CANCELLED', reason: 'Cliente desistiu da compra.' });
    expect(res2.status).toBe(200);

    const history2 = await historyFor(id);
    expect(history2.map((h) => h.status)).toEqual(['SEPARATING', 'CANCELLED']);
    expect(history2[0].id).toBe(firstRowId);
  });

  it('blocks every manual transition out of AWAITING_PAYMENT', async () => {
    const token = await adminToken();

    const toApproved = await seedOrder('AWAITING_PAYMENT');
    const res1 = await patch(token, toApproved, { status: 'PAYMENT_APPROVED' });
    expect(res1.status).toBe(400);
    expect((await db.orm.public.Order.where({ id: toApproved }).first())?.status).toBe('AWAITING_PAYMENT');
    expect(await historyFor(toApproved)).toHaveLength(0);

    const toProducing = await seedOrder('AWAITING_PAYMENT');
    const res2 = await patch(token, toProducing, { status: 'SEPARATING' });
    expect(res2.status).toBe(409);
    expect((await db.orm.public.Order.where({ id: toProducing }).first())?.status).toBe('AWAITING_PAYMENT');
    expect(await historyFor(toProducing)).toHaveLength(0);
  });

  it('rejects a status value outside the allowed set with a validation error', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');

    const res = await patch(token, id, { status: 'CANCELLED' });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');

    expect((await db.orm.public.Order.where({ id }).first())?.status).toBe('PAYMENT_APPROVED');
    expect(await historyFor(id)).toHaveLength(0);
  });

  it('returns 404 for an unknown order id', async () => {
    const token = await adminToken();
    const res = await patch(token, crypto.randomUUID(), { status: 'SEPARATING' });
    expect(res.status).toBe(404);
  });
});

describe('Admin order cancellation cascades to shipment and NF-e (DB integration)', () => {
  it('cancels a non-posted shipment and an authorized NF-e when the order is cancelled', async () => {
    const token = await adminToken();
    const orderId = await seedOrder('SEPARATING');
    const shipmentId = await seedShipment(orderId, { status: 'LABEL_PURCHASED', postedAt: null });
    const fiscalDocumentId = await seedFiscalDocument(orderId, { status: 'AUTHORIZED' });

    const res = await patch(token, orderId, { status: 'CANCELLED', reason: 'Cliente desistiu da compra' });
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('CANCELLED');

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.status).toBe('CANCELLED');

    const fiscalDocument = await db.orm.public.FiscalDocument.where({ id: fiscalDocumentId }).first();
    expect(fiscalDocument?.status).toBe('CANCELLED');
  });

  it('leaves an already-posted shipment untouched', async () => {
    const token = await adminToken();
    const orderId = await seedOrder('SEPARATING');
    const shipmentId = await seedShipment(orderId, { status: 'POSTED', postedAt: new Date() });

    const res = await patch(token, orderId, { status: 'CANCELLED', reason: 'Cliente desistiu da compra' });
    expect(res.status).toBe(200);

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.status).toBe('POSTED');
  });

  it('still cancels the order and raises an operator task when the NF-e cascade fails (window expired)', async () => {
    const token = await adminToken();
    const orderId = await seedOrder('SEPARATING');
    const fiscalDocumentId = await seedFiscalDocument(orderId, {
      status: 'AUTHORIZED',
      authorizedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    });

    const res = await patch(token, orderId, { status: 'CANCELLED', reason: 'Cliente desistiu da compra' });
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('CANCELLED');

    const fiscalDocument = await db.orm.public.FiscalDocument.where({ id: fiscalDocumentId }).first();
    expect(fiscalDocument?.status).toBe('AUTHORIZED');

    const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'NFE_EMISSION_FAILED' }).all();
    expect(tasks.length).toBeGreaterThanOrEqual(1);
  });

  it('cancels cleanly with no cascade side effects when there is no shipment or NF-e', async () => {
    const token = await adminToken();
    const orderId = await seedOrder('SEPARATING');

    const res = await patch(token, orderId, { status: 'CANCELLED', reason: 'Cliente desistiu da compra' });
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('CANCELLED');
  });

  it('sends the buyer a cancellation email (dev-mode logged) without affecting the cancellation itself', async () => {
    const token = await adminToken();
    const orderId = await seedOrder('SEPARATING');

    const originalWarn = console.warn;
    const originalError = console.error;
    const warn: string[] = [];
    console.warn = (...args: unknown[]) => { warn.push(String(args[0])); };
    console.error = () => {};

    let status = 0;
    try {
      const res = await patch(token, orderId, { status: 'CANCELLED', reason: 'Cliente desistiu da compra' });
      status = res.status;
      // The email send is a fire-and-forget `.catch()`-guarded call (never
      // awaited by cancelOrder) that still does a real DB round-trip to load
      // the order: wait (bounded) for its logged line instead of sleeping.
      await waitUntil(() => warn.some((msg) => msg.includes(asLogged(`Pedido #${orderId} cancelado`))), {
        label: 'the cancellation e-mail warning',
      });
    } finally {
      console.warn = originalWarn;
      console.error = originalError;
    }

    expect(status).toBe(200);
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('CANCELLED');
    expect(warn.some((msg) => msg.includes(asLogged(`Pedido #${orderId} cancelado`)))).toBe(true);
  });
});

function reprocess(token: string, id: string) {
  return Promise.resolve(
    orderReprocessPOST(
      new NextRequest(`http://localhost/api/admin/orders/${id}/reprocess`, {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      params(id),
    ),
  );
}

describe('POST /api/admin/orders/[id]/reprocess (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const id = await seedOrder('PAYMENT_APPROVED');
    const res = await orderReprocessPOST(
      new NextRequest(`http://localhost/api/admin/orders/${id}/reprocess`, { method: 'POST' }),
      params(id),
    );
    expect(res.status).toBe(401);
  });

  it('returns 404 for an unknown order id', async () => {
    const token = await adminToken();
    const res = await reprocess(token, crypto.randomUUID());
    expect(res.status).toBe(404);
  });

  it('re-runs the fulfilment pipeline and never fails the request, even when a step errors', async () => {
    const token = await adminToken();
    // No items/shipping address seeded — ShipmentService.createDraft throws;
    // the orchestrator isolates it.
    const id = await seedOrder('PAYMENT_APPROVED');

    const res = await reprocess(token, id);
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.id).toBe(id);

    const tasks = await db.orm.public.AdminTask.where({ orderId: id }).all();
    expect(tasks.length).toBeGreaterThanOrEqual(1);
  });
});

describe('GET /api/admin/orders/[id] (DB integration)', () => {
  it('includes items, the customer, and time-sorted status history', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');

    await patch(token, id, { status: 'SEPARATING' });
    await patch(token, id, { status: 'CANCELLED', reason: 'Cliente desistiu da compra.' });

    const body = await detail(token, id).then((r) => r.json());
    expect(body.data.id).toBe(id);
    expect(body.data.user).toBeTruthy();
    expect(Array.isArray(body.data.orderItems)).toBe(true);
    expect(body.data.statusHistory.map((h: { status: string }) => h.status)).toEqual(['SEPARATING', 'CANCELLED']);
  });

  // Real-app QA 2026-10-19: the admin saw "Produto afbb8369". The test above seeds no items,
  // so nothing ever checked what an item carries.
  it("names each item's product", async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');
    const productId = crypto.randomUUID();
    await db.orm.public.Product.create({
      id: productId,
      slug: `slug-${productId}`,
      categoryId: await testCategoryId(),
      tarotCard: 'A Lua',
      name: 'Essência Lua Cheia',
      description: 'Um blend ritualístico.',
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
      ncm: '33019090',
      cfop: '5102',
      originCode: 0,
      unidadeComercial: 'UN',
      price: '100.00',
      stock: 10,
      updatedAt: new Date(),
    });
    await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId: id, productId, quantity: 1, price: '100.00' });

    const body = await detail(token, id).then((r) => r.json());

    expect(body.data.orderItems).toEqual([
      expect.objectContaining({ productId, quantity: 1, productName: 'Essência Lua Cheia' }),
    ]);
    expect(body.data.orderItems[0].product).toBeUndefined();
  });

  it('returns 404 for an unknown order id', async () => {
    const token = await adminToken();
    const res = await detail(token, crypto.randomUUID());
    expect(res.status).toBe(404);
  });

  it('includes every OrderPromotion row (name, code, type, value, target, appliedAmount), oldest first', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');

    await addOrderPromotion(id, {
      name: 'Boas-vindas',
      code: 'BEMVINDO10',
      discountType: 'PERCENTAGE',
      value: '10',
      targetType: 'CART_TOTAL',
      appliedAmount: '10.00',
      createdAt: new Date('2026-01-01T10:00:00Z'),
    });
    await addOrderPromotion(id, {
      name: 'Frete fixo',
      code: null,
      discountType: 'FIXED',
      value: '5',
      targetType: 'CART_TOTAL',
      appliedAmount: '5.00',
      createdAt: new Date('2026-01-02T10:00:00Z'),
    });

    const body = await detail(token, id).then((r) => r.json());
    expect(body.data.promotions).toHaveLength(2);
    expect(body.data.promotions[0]).toMatchObject({
      name: 'Boas-vindas',
      code: 'BEMVINDO10',
      discountType: 'PERCENTAGE',
      value: 10,
      targetType: 'CART_TOTAL',
      appliedAmount: 10,
    });
    expect(body.data.promotions[1]).toMatchObject({
      name: 'Frete fixo',
      code: null,
      discountType: 'FIXED',
      appliedAmount: 5,
    });
  });

  it('returns an empty promotions list for an order with no promotions applied', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');

    const body = await detail(token, id).then((r) => r.json());
    expect(body.data.promotions).toEqual([]);
    expect(Number(body.data.discount)).toBe(0);
  });

  it('reports no fiscal document for an order that has none', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');

    const body = await detail(token, id).then((r) => r.json());
    expect(body.data.fiscalDocument).toBeNull();
  });

  it('reconciles a stale PROCESSING fiscal document lazily on read and reports it authorized', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');
    await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId: id,
      ref: `pedido-${id}`,
      status: 'PROCESSING',
      emissionRequestedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const body = await detail(token, id).then((r) => r.json());
    expect(body.data.fiscalDocument.status).toBe('AUTHORIZED');
    expect(body.data.fiscalDocument.chave).toBeTruthy();

    const doc = await db.orm.public.FiscalDocument.where({ orderId: id }).first();
    expect(doc?.status).toBe('AUTHORIZED');
  });

  it('includes the locked ShippingQuote', async () => {
    const token = await adminToken();
    const id = await seedOrder('PAYMENT_APPROVED');
    await db.orm.public.ShippingQuote.create({
      id: crypto.randomUUID(),
      orderId: id,
      source: 'SUPERFRETE_LIVE',
      fromCep: '01310100',
      toCep: '20040020',
      serviceId: 1,
      serviceName: 'PAC',
      price: '15.00',
      insuranceValue: '100.00',
      packedWeightGrams: 500,
      packedHeightMm: 100,
      packedWidthMm: 100,
      packedLengthMm: 100,
      createdAt: new Date(),
    });

    const body = await detail(token, id).then((r) => r.json());
    expect(body.data.shippingQuote).toBeTruthy();
    expect(body.data.shippingQuote.serviceName).toBe('PAC');
    expect(Number(body.data.shippingQuote.price)).toBe(15);
  });
});
