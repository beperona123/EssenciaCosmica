import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as dispatchExternalPOST } from '@/app/api/admin/orders/[id]/dispatch-external/route';
import { PATCH as orderPATCH } from '@/app/api/admin/orders/[id]/route';
import { SuperFreteService } from '@/services/shipping/superfrete.service';
import { testCategoryId } from './fixtures/category';
import { asLogged, settle, waitUntil } from './fixtures/waitUntil';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const MOCK_SUPERFRETE_ID = 'sf-panel-123';

beforeAll(() => {
  process.env.MOCK_SUPERFRETE = '1';
});

afterAll(() => {
  delete process.env.MOCK_SUPERFRETE;
});

/**
 * Lets the fire-and-forget shipped email (started by `advanceStatus`) land before `captureWarn` restores
 * `console.warn`: waits (bounded) for its logged line, then settles briefly so a second one would still show.
 */
async function awaitShippedEmail(lines: string[], orderId: string): Promise<void> {
  await waitUntil(() => lines.some((line) => line.includes(asLogged(`Pedido #${orderId} está a caminho`))), {
    label: 'the shipped e-mail warning',
  });
  await settle();
}

type DispatchResponse = Awaited<ReturnType<typeof dispatchExternal>>;

/** `jest` isn't an ambient global under this ESM integration config: patch `console.warn` and restore it. */
async function captureWarn(fn: (lines: string[]) => Promise<void>): Promise<string[]> {
  const original = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await fn(lines);
    return lines;
  } finally {
    console.warn = original;
  }
}

async function adminToken(): Promise<string> {
  const email = `admin-dispatch-ext-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Dispatch Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

/** A paid order with a DRAFT shipment and, unless `withNfe: false`, an authorized NF-e. */
/** One order item on a fresh product whose batch has the given status and launch date. */
async function seedItem(orderId: string, status: 'ACTIVE' | 'PRE_SALE' | 'SOLD_OUT', launchDate: Date | null) {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: 'Óleo Essencial',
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
    price: '50.00',
    stock: 10,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    regularPrice: '50.00',
    status,
    launchDate,
    createdAt: new Date(),
  });
  await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId, productId, batchId, quantity: 1, price: '50.00' });
}

async function seedPaidOrder({
  withNfe = true,
  shipmentStatus = 'DRAFT',
  batch,
}: {
  withNfe?: boolean;
  shipmentStatus?: 'DRAFT' | 'LABEL_PURCHASED';
  batch?: { status: 'ACTIVE' | 'PRE_SALE' | 'SOLD_OUT'; launchDate: Date | null };
} = {}) {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-dispatch-ext-${userId}@test.com`,
    name: 'Maria Silva',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'PAYMENT_APPROVED',
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    updatedAt: new Date(),
  });
  if (batch) await seedItem(orderId, batch.status, batch.launchDate);
  const shipmentId = crypto.randomUUID();
  await db.orm.public.Shipment.create({
    id: shipmentId,
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: shipmentStatus,
    provider: 'superfrete',
    toName: 'Maria Silva',
    toCep: '20040020',
    toStreet: 'Rua B',
    toNumber: '10',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  if (withNfe) {
    await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId,
      ref: `manual-${orderId}`,
      status: 'AUTHORIZED',
      source: 'MANUAL',
      chave: `${'3'.repeat(43)}6`, // valid check digit
      authorizedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
  return { orderId, shipmentId };
}

function dispatchExternal(token: string, orderId: string, body: unknown) {
  return Promise.resolve(
    dispatchExternalPOST(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/dispatch-external`, {
        method: 'POST',
        headers: token ? { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' } : { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

async function historyFor(orderId: string): Promise<string[]> {
  const rows = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
  return [...rows]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((row) => row.status as string);
}

describe('POST /api/admin/orders/[id]/dispatch-external — "Despachei por fora" (DB integration)', () => {
  it('refuses a request without an admin token', async () => {
    const { orderId } = await seedPaidOrder();
    const res = await dispatchExternal('', orderId, { carrier: 'Correios', trackingCode: 'AA1' });
    expect(res.status).toBe(401);
  });

  it('with a SuperFrete order id: links it, marks the shipment posted and the order SHIPPED through SEPARATING, and emails the buyer', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidOrder();

    let status = 0;
    const shippedLine = asLogged(`Pedido #${orderId} está a caminho`);
    const warnings = await captureWarn(async (lines) => {
      status = (await dispatchExternal(token, orderId, { superfreteOrderId: MOCK_SUPERFRETE_ID })).status;
      // The shipped e-mail is fire-and-forget: wait (bounded) for it, then settle briefly so a second one would still show.
      await waitUntil(() => lines.some((line) => line.includes(shippedLine)), { label: 'the shipped e-mail warning' });
      await settle();
    });

    expect(status).toBe(200);
    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment).toEqual(expect.objectContaining({ superfreteOrderId: MOCK_SUPERFRETE_ID, status: 'POSTED' }));
    expect(shipment?.trackingCode).toBeTruthy();
    expect(shipment?.postedAt).toBeTruthy();

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('SHIPPED');
    expect(order?.postedAt).toBeTruthy();
    expect(await historyFor(orderId)).toEqual(['SEPARATING', 'SHIPPED']);

    // Exactly one shipped email (dev-mode logged): advanceStatus sends it, the dispatch doesn't repeat it.
    expect(warnings.filter((line) => line.includes(shippedLine))).toHaveLength(1);
  });

  it('with a carrier and tracking code only: records them, and the order becomes SHIPPED', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidOrder();

    const res = await dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA123456789BR' });

    expect(res.status).toBe(200);
    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment).toEqual(expect.objectContaining({ carrier: 'Correios', trackingCode: 'AA123456789BR', status: 'POSTED' }));
    expect(shipment?.superfreteOrderId).toBeNull();
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
  });

  it('refuses without an authorized NF-e, and nothing changes', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidOrder({ withNfe: false });

    const res = await dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA1' });

    expect(res.status).toBe(409);
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('PAYMENT_APPROVED');
    expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.status).toBe('DRAFT');
  });

  it('refuses while an item is still in pre-sale (also a pre-sale sold out before its date), and nothing changes', async () => {
    const token = await adminToken();
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    for (const batch of [
      { status: 'PRE_SALE' as const, launchDate: future },
      { status: 'SOLD_OUT' as const, launchDate: future },
    ]) {
      const { orderId, shipmentId } = await seedPaidOrder({ batch });

      const res = await dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA1' });

      expect(res.status).toBe(409);
      expect((await res.json()).error ?? '').toMatch(/pré-venda/);
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('PAYMENT_APPROVED');
      expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.status).toBe('DRAFT');
    }
  });

  it('records the dispatch of an order whose batch sold out after launch', async () => {
    const token = await adminToken();
    const { orderId } = await seedPaidOrder({
      batch: { status: 'SOLD_OUT', launchDate: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    });

    const res = await dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA1' });

    expect(res.status).toBe(200);
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
  });

  it('two dispatches of the same order at once: one records it, the other is refused, and the recorded tracking survives', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidOrder();

    let responses: DispatchResponse[] = [];
    await captureWarn(async (lines) => {
      responses = await Promise.all([
        dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA111111111BR' }),
        dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA111111111BR' }),
      ]);
      await awaitShippedEmail(lines, orderId);
    });

    expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment).toEqual(expect.objectContaining({ status: 'POSTED', carrier: 'Correios', trackingCode: 'AA111111111BR' }));
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
    expect(await historyFor(orderId)).toEqual(['SEPARATING', 'SHIPPED']);
  });

  // The window that makes the race real: the SuperFrete lookup (~1 s in production) sits
  // between reading the shipment and writing it, so a double click on "Registrar despacho"
  // lets both requests read a label-less shipment. The lookup is held until both requests
  // reach it, so both always pass the read; without the guarded write, the loser's put-back
  // erased the winner's tracking and left a SHIPPED order with a DRAFT shipment.
  it('two SuperFrete dispatches racing past the shipment read: the recorded tracking survives', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidOrder();
    // `jest` isn't an ambient global under this ESM config: patch the static method directly
    // (as shipping-quote.integration.ts does) and restore it in `finally`.
    const original = SuperFreteService.getOrderInfo;
    let release!: () => void;
    const bothArrived = new Promise<void>((resolve) => { release = resolve; });
    let arrivals = 0;
    SuperFreteService.getOrderInfo = (async (id: string) => {
      arrivals += 1;
      if (arrivals === 2) release();
      await bothArrived;
      return original.call(SuperFreteService, id);
    }) as typeof original;

    try {
      let responses: DispatchResponse[] = [];
      await captureWarn(async (lines) => {
        responses = await Promise.all([
          dispatchExternal(token, orderId, { superfreteOrderId: MOCK_SUPERFRETE_ID }),
          dispatchExternal(token, orderId, { superfreteOrderId: MOCK_SUPERFRETE_ID }),
        ]);
        await awaitShippedEmail(lines, orderId);
      });

      expect(arrivals).toBe(2);
      expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(shipment).toEqual(expect.objectContaining({ status: 'POSTED', superfreteOrderId: MOCK_SUPERFRETE_ID }));
      expect(shipment?.trackingCode).toBeTruthy();
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
    } finally {
      SuperFreteService.getOrderInfo = original;
    }
  });

  it('refuses while a paid label waits for confirmation', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidOrder();
    await db.orm.public.Shipment.where({ id: shipmentId }).update({ superfreteOrderId: 'sf-waiting', updatedAt: new Date() });

    const res = await dispatchExternal(token, orderId, { carrier: 'Correios', trackingCode: 'AA1' });
    expect(res.status).toBe(409);
    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect([shipment?.status, shipment?.superfreteOrderId]).toEqual(['DRAFT', 'sf-waiting']);
  });

  it('refuses a shipment that already has a label', async () => {
    const token = await adminToken();
    const { orderId } = await seedPaidOrder({ shipmentStatus: 'LABEL_PURCHASED' });

    const res = await dispatchExternal(token, orderId, { superfreteOrderId: MOCK_SUPERFRETE_ID });
    expect(res.status).toBe(409);
  });

  it.each([
    ['nothing', {}],
    ['a carrier without a tracking code', { carrier: 'Correios' }],
    ['both a SuperFrete id and a carrier', { superfreteOrderId: 'sf-1', carrier: 'Correios', trackingCode: 'AA1' }],
  ])('refuses a body with %s', async (_label, body) => {
    const token = await adminToken();
    const { orderId } = await seedPaidOrder();

    const res = await dispatchExternal(token, orderId, body);
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/admin/orders/[id] no longer sets SHIPPED (manual-fulfilment D5)', () => {
  it('refuses SHIPPED with a validation error pointing to "Despachei por fora"', async () => {
    const token = await adminToken();
    const { orderId } = await seedPaidOrder();
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'SEPARATING', updatedAt: new Date() });

    const res = await orderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'SHIPPED' }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('Despachei por fora');
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SEPARATING');
  });

  it('refuses DELIVERED straight from separation without an authorized NF-e (no skipping the NF-e)', async () => {
    const token = await adminToken();
    const { orderId } = await seedPaidOrder({ withNfe: false });
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'SEPARATING', updatedAt: new Date() });

    const res = await orderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'DELIVERED' }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );

    expect(res.status).toBe(409);
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SEPARATING');
  });
});
