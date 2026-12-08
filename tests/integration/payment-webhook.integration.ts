import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import type { OrderStatus } from '@/lib/constants/order-status';
import { hashPassword } from '@/lib/auth/password';
import { resetRefusedCallThrottleForTests } from '@/lib/apiHandler';
import { POST as webhookPOST } from '@/app/api/webhooks/payment-confirmation/route';
import { PATCH as adminOrderPATCH } from '@/app/api/admin/orders/[id]/route';
import { update as updateStoreConfig, __resetCacheForTests } from '@/services/config/store-config.service';
import { testCategoryId } from './fixtures/category';
import { asLogged, settle, waitUntil } from './fixtures/waitUntil';
import { abacatePayWebhookEvent, abacatePayWebhookRequest } from '../abacatepayWebhookEvent';
import { markMockChargePaid } from '@/services/payments/abacatepay.mock';

// The route confirms each payment with AbacatePay before approving (design D5 of
// abacatepay-webhook-signature-verification); the mock answers from the charges
// marked paid below, so no test reaches the real API.
process.env.MOCK_ABACATEPAY = '1';

/**
 * Waits (bounded) for the fire-and-forget notification warnings `OrderService.confirmPayment` starts (not
 * awaited by the webhook response) to be logged — each does a real DB round-trip — then settles briefly so a
 * line asserted absent below would still have time to appear.
 */
async function waitForSends(warn: string[], expected: string[]): Promise<void> {
  await waitUntil(() => expected.every((part) => warn.some((msg) => msg.includes(part))), {
    label: `e-mail warnings: ${expected.join(', ')}`,
  });
  await settle();
}

/**
 * `jest` isn't an ambient global under this ESM integration config (see
 * `shipping-quote.integration.ts`'s note) — monkey-patch `console.warn`/
 * `console.error` directly and restore them in `finally`.
 */
async function captureConsole(fn: (logs: { warn: string[]; error: string[] }) => Promise<void>): Promise<{ warn: string[]; error: string[] }> {
  const originalWarn = console.warn;
  const originalError = console.error;
  const warn: string[] = [];
  const error: string[] = [];
  console.warn = (...args: unknown[]) => { warn.push(String(args[0])); };
  console.error = (...args: unknown[]) => { error.push(String(args[0])); };
  try {
    await fn({ warn, error });
    return { warn, error };
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
}

const SECRET = 'test-abacatepay-webhook-secret';
const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const originalSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;

beforeEach(async () => {
  process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;
  process.env.MOCK_DADOSJAH = '1';
  // The refused-call warning is throttled per process: earlier 401 cases in this file must not hide this one's line.
  resetRefusedCallThrottleForTests();
  __resetCacheForTests();
  // relock/emitForOrder now fail closed via assertConfigured() (see
  // launch-readiness-seeding) — give the fulfilment pipeline a complete,
  // non-placeholder store configuration so it can actually run.
  await updateStoreConfig({
    cnpj: '11222333000181',
    superFreteFromCep: '01001000',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@essenciacosmica.com',
    razaoSocial: 'Essência Cósmica Comércio de Cosméticos LTDA',
    inscricaoEstadual: '110042490114',
    logradouro: 'Rua das Flores',
    numero: '123',
    bairro: 'Centro',
    municipio: 'São Paulo',
    cep: '01001000',
    uf: 'SP',
  });
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.ABACATEPAY_WEBHOOK_SECRET;
  else process.env.ABACATEPAY_WEBHOOK_SECRET = originalSecret;
  delete process.env.MOCK_DADOSJAH;
});

/** Fiscal prerequisites `FiscalService.buildNfePayload` needs: a classified product, an item, a shipping address, a locked quote. */
async function addFiscalPrereqs(orderId: string): Promise<void> {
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
    price: '100.00',
    stock: 10,
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId, productId, quantity: 1, price: '100.00' });
  await db.orm.public.OrderShippingAddress.create({
    id: crypto.randomUUID(),
    orderId,
    recipientName: 'Maria Silva',
    recipientCpf: '12345678909',
    cep: '20040020',
    street: 'Rua B',
    number: '10',
    district: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
    createdAt: new Date(),
  });
}

/**
 * Seeds an order with a stored PIX charge (`mock_<order id>`). By default the
 * charge is marked paid in the AbacatePay mock, as after "Simular pagamento";
 * `chargePaid: false` leaves it PENDING.
 */
async function seedOrder(status: OrderStatus, { chargePaid = true }: { chargePaid?: boolean } = {}): Promise<string> {
  const id = crypto.randomUUID();
  const email = `buyer-webhook-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  await db.orm.public.Order.create({
    id,
    userId: user.id,
    status,
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    pixChargeId: `mock_${id}`,
    updatedAt: new Date(),
  });
  await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId: id, status });
  if (chargePaid) await markMockChargePaid(`mock_${id}`);
  return id;
}

/**
 * Posts `body` the way AbacatePay delivers it: the secret in `X-Webhook-Secret`
 * (and in the `?webhookSecret=` copy AbacatePay appends), and the body signed with
 * the published key. Each override strips or corrupts one part, for the rejection cases.
 */
function call(
  body: unknown,
  webhookSecret?: string,
  overrides: { secretInHeader?: boolean; secretInQuery?: boolean; signature?: string | null; sentBody?: string } = {},
) {
  const { secretInHeader = true, secretInQuery = true } = overrides;
  const request = abacatePayWebhookRequest(body, webhookSecret ?? '');
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (webhookSecret !== undefined && secretInHeader) headers['x-webhook-secret'] = webhookSecret;
  const signature = overrides.signature === undefined ? request.headers['x-webhook-signature'] : overrides.signature;
  if (signature !== null) headers['x-webhook-signature'] = signature;
  const qs = webhookSecret !== undefined && secretInQuery ? request.query : '';
  return Promise.resolve(
    webhookPOST(
      new NextRequest(`http://localhost/api/webhooks/payment-confirmation${qs}`, {
        method: 'POST',
        headers,
        body: overrides.sentBody ?? request.rawBody,
      }),
    ),
  );
}

async function historyFor(orderId: string) {
  const rows = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
  return [...rows].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

describe('POST /api/webhooks/payment-confirmation (AbacatePay, DB integration)', () => {
  it('rejects every call when the webhook secret is unset (fail closed)', async () => {
    delete process.env.ABACATEPAY_WEBHOOK_SECRET;
    const orderId = await seedOrder('AWAITING_PAYMENT');

    const res = await call(abacatePayWebhookEvent(orderId), SECRET);
    expect(res.status).toBe(500);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('rejects a call with no secret at all', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId));
    expect(res.status).toBe(401);
  });

  it('rejects a call whose secret is only in the webhookSecret query (no X-Webhook-Secret header)', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId), SECRET, { secretInHeader: false });
    expect(res.status).toBe(401);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('accepts the secret from the header alone, with no query copy', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId), SECRET, { secretInQuery: false });
    expect(res.status).toBe(200);
  });

  it('rejects a call with no X-Webhook-Signature header', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId), SECRET, { signature: null });
    expect(res.status).toBe(401);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('rejects a body that differs from the one the signature was computed over', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const otherOrderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId), SECRET, {
      sentBody: JSON.stringify(abacatePayWebhookEvent(otherOrderId)),
    });
    expect(res.status).toBe(401);

    const other = await db.orm.public.Order.where({ id: otherOrderId }).first();
    expect(other?.status).toBe('AWAITING_PAYMENT');
  });

  it('rejects a call with the wrong webhookSecret', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId), 'wrong-secret');
    expect(res.status).toBe(401);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('logs a refused call (wrong secret) with its path and status, never the secret or the query (fix-webhook-ignore-logging)', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const out: { status?: number } = {};
    const { warn } = await captureConsole(async () => {
      out.status = (await call(abacatePayWebhookEvent(orderId), 'wrong-secret')).status;
    });

    expect(out.status).toBe(401);
    const lines = warn.filter((line) => line.includes('/api/webhooks/payment-confirmation'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('401');
    expect(lines[0]).toContain('reason=secret-mismatch');
    expect(lines[0]).not.toContain('wrong-secret');
    expect(lines[0]).not.toContain('webhookSecret');
    expect(lines[0]).not.toContain(orderId);
  });

  it('rejects with 409 and leaves the order unchanged when AbacatePay does not report the charge as paid', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT', { chargePaid: false });

    const res = await call(abacatePayWebhookEvent(orderId), SECRET);
    expect(res.status).toBe(409);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('acknowledges but ignores an event type it does not act on', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayWebhookEvent(orderId, 'transparent.refunded'), SECRET);
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('logs the reason of an ignored event, with the response and the order unchanged (fix-webhook-ignore-logging)', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const out: { res?: Response } = {};
    const { warn } = await captureConsole(async () => {
      out.res = await call(abacatePayWebhookEvent(orderId, 'transparent.refunded'), SECRET);
    });

    expect(out.res?.status).toBe(200);
    expect(await out.res?.json()).toEqual({ ignored: true });
    const lines = warn.filter((line) => line.includes('/api/webhooks/payment-confirmation'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('event-not-handled');
    expect(lines[0]).not.toContain(orderId);
    expect(lines[0]).not.toContain(SECRET);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('acknowledges but ignores a transparent.completed event that carries no externalId', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayWebhookEvent(orderId);
    const res = await call({ ...event, data: { ...event.data, transparent: { ...event.data.transparent, externalId: null } } }, SECRET);
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it.each([
    ['omits externalId', undefined],
    ['carries an empty externalId', ''],
  ])('acknowledges but ignores an event whose transparent object %s', async (_label, externalId) => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayWebhookEvent(orderId, 'transparent.refunded');
    const transparent: Record<string, unknown> = { ...event.data.transparent, externalId };
    if (externalId === undefined) delete transparent.externalId;
    const res = await call({ ...event, data: { ...event.data, transparent } }, SECRET);
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('approves payment on a verified transparent.completed event and records history', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    await addFiscalPrereqs(orderId);

    const res = await call(abacatePayWebhookEvent(orderId), SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.status).toBe('PAYMENT_APPROVED');
    expect(json.changed).toBe(true);

    const history = await historyFor(orderId);
    expect(history.map((h) => h.status)).toEqual(['AWAITING_PAYMENT', 'PAYMENT_APPROVED']);
  });

  it('creates no FiscalDocument on a confirmed Pix — the NF-e is emitted on entry to SEPARATING', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    await addFiscalPrereqs(orderId);

    const res = await call(abacatePayWebhookEvent(orderId), SECRET);
    expect(res.status).toBe(200);
    expect((await res.json()).changed).toBe(true);

    const fiscalDocs = await db.orm.public.FiscalDocument.where({ orderId }).all();
    expect(fiscalDocs).toHaveLength(0);
  });

  it('sends the buyer a confirmation email (dev-mode logged) without affecting the transition; admin email is skipped when unset', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    await addFiscalPrereqs(orderId);

    let status = 0;
    let data: { status: string } | undefined;
    const { warn, error } = await captureConsole(async (logs) => {
      const res = await call(abacatePayWebhookEvent(orderId), SECRET);
      status = res.status;
      data = (await res.json()).data;
      await waitForSends(logs.warn, [asLogged(`Pedido #${orderId} confirmado`)]);
    });

    expect(status).toBe(200);
    expect(data?.status).toBe('PAYMENT_APPROVED');
    expect(warn.some((msg) => msg.includes(asLogged(`Pedido #${orderId} confirmado`)))).toBe(true);
    expect(warn.some((msg) => msg.includes('Pagamento confirmado'))).toBe(false);
    expect(error.some((msg) => msg.includes('sendOrderConfirmedEmail') || msg.includes('sendAdminOrderConfirmedEmail'))).toBe(false);
  });

  it('also notifies the configured admin address without affecting the transition or the buyer email', async () => {
    await updateStoreConfig({ adminNotificationEmail: 'admin@essenciacosmica.com' });
    const orderId = await seedOrder('AWAITING_PAYMENT');
    await addFiscalPrereqs(orderId);

    let status = 0;
    let data: { status: string } | undefined;
    const { warn, error } = await captureConsole(async (logs) => {
      const res = await call(abacatePayWebhookEvent(orderId), SECRET);
      status = res.status;
      data = (await res.json()).data;
      await waitForSends(logs.warn, [asLogged(`Pedido #${orderId} confirmado`), 'Pagamento confirmado']);
    });

    expect(status).toBe(200);
    expect(data?.status).toBe('PAYMENT_APPROVED');
    expect(warn.some((msg) => msg.includes(asLogged(`Pedido #${orderId} confirmado`)))).toBe(true);
    expect(warn.some((msg) => msg.includes('Pagamento confirmado'))).toBe(true);
    expect(error.some((msg) => msg.includes('sendOrderConfirmedEmail') || msg.includes('sendAdminOrderConfirmedEmail'))).toBe(false);
  });

  it('still returns 200 and does not fail the webhook when a fulfilment step fails (order missing items/address)', async () => {
    // No addFiscalPrereqs() call — the order has no items/shipping address,
    // so ShipmentService.createDraft throws inside the orchestrator and
    // raises its own task. No NF-e is attempted at payment time.
    const orderId = await seedOrder('AWAITING_PAYMENT');

    const res = await call(abacatePayWebhookEvent(orderId), SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.changed).toBe(true);

    const tasks = await db.orm.public.AdminTask.where({ orderId }).all();
    expect(tasks.some((t) => t.type === 'SHIPMENT_EXCEPTION')).toBe(true);
    expect(tasks.some((t) => t.type === 'NFE_EMISSION_FAILED')).toBe(false);
  });

  it('makes a duplicate confirmation event for the same order a no-op', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayWebhookEvent(orderId);

    const first = await call(event, SECRET);
    expect(first.status).toBe(200);

    const second = await call(event, SECRET);
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson).toEqual({ duplicate: true });

    const history = await historyFor(orderId);
    expect(history).toHaveLength(2);
  });

  it('deduplicates concurrent deliveries of the same event via the webhook ledger', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    await addFiscalPrereqs(orderId);
    const event = abacatePayWebhookEvent(orderId);

    const responses = await Promise.all([
      call(event, SECRET),
      call(event, SECRET),
      call(event, SECRET),
      call(event, SECRET),
    ]);

    const statuses = responses.map((r) => r.status);
    expect(statuses.every((s) => s === 200 || s === 409)).toBe(true);
    expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);

    const history = await historyFor(orderId);
    expect(history.map((h) => h.status)).toEqual(['AWAITING_PAYMENT', 'PAYMENT_APPROVED']);

    const ledgerRows = await db.orm.public.PaymentWebhookEvent.where({ eventId: event.id }).all();
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.processedAt).not.toBeNull();
  });

  it('releases the claim when a delivery fails so redelivery approves the order', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT', { chargePaid: false });
    const event = abacatePayWebhookEvent(orderId);

    const first = await call(event, SECRET);
    expect(first.status).toBe(409);

    // Claim must have been released so the gateway's retry can process it.
    const rowsAfterFailure = await db.orm.public.PaymentWebhookEvent.where({ eventId: event.id }).all();
    expect(rowsAfterFailure).toHaveLength(0);

    await markMockChargePaid(`mock_${orderId}`);
    const retry = await call(event, SECRET);
    expect(retry.status).toBe(200);
    const retryJson = await retry.json();
    expect(retryJson.changed).toBe(true);
    expect(retryJson.data.status).toBe('PAYMENT_APPROVED');
  });

  it('returns 409 for an in-flight claim within the lease window', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayWebhookEvent(orderId);

    await db.orm.public.PaymentWebhookEvent.create({
      id: crypto.randomUUID(),
      provider: 'abacatepay',
      eventId: event.id,
      eventType: 'transparent.completed',
      orderId,
      receivedAt: new Date(),
      processedAt: null,
    });

    const res = await call(event, SECRET);
    expect(res.status).toBe(409);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('takes over a stale unprocessed claim after the lease and processes it', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayWebhookEvent(orderId);

    await db.orm.public.PaymentWebhookEvent.create({
      id: crypto.randomUUID(),
      provider: 'abacatepay',
      eventId: event.id,
      eventType: 'transparent.completed',
      orderId,
      receivedAt: new Date(Date.now() - 120_000),
      processedAt: null,
    });

    const res = await call(event, SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.changed).toBe(true);
    expect(json.data.status).toBe('PAYMENT_APPROVED');

    const row = await db.orm.public.PaymentWebhookEvent.where({ eventId: event.id }).first();
    expect(row?.processedAt).not.toBeNull();
  });

  it('writes no PaymentWebhookEvent row for an ignored event type', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayWebhookEvent(orderId, 'transparent.refunded');

    const res = await call(event, SECRET);
    expect(res.status).toBe(200);

    const rows = await db.orm.public.PaymentWebhookEvent.where({ eventId: event.id }).all();
    expect(rows).toHaveLength(0);
  });

  it('runs fulfilment when a stale claim is taken over after a crash post-approval (single shipment draft)', async () => {
    const orderId = await seedOrder('PAYMENT_APPROVED');
    await addFiscalPrereqs(orderId);
    await db.orm.public.ShippingQuote.create({
      id: crypto.randomUUID(),
      orderId,
      provider: 'superfrete',
      source: 'FLAT_RULE_FALLBACK',
      fromCep: '01001000',
      toCep: '20040020',
      serviceId: 1,
      serviceName: 'PAC',
      price: '25.00',
      insuranceValue: '100.00',
      packedWeightGrams: 200,
      packedHeightMm: 100,
      packedWidthMm: 100,
      packedLengthMm: 100,
      isEstimated: false,
      lockedAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const event = abacatePayWebhookEvent(orderId);
    await db.orm.public.PaymentWebhookEvent.create({
      id: crypto.randomUUID(),
      provider: 'abacatepay',
      eventId: event.id,
      eventType: 'transparent.completed',
      orderId,
      receivedAt: new Date(Date.now() - 120_000),
      processedAt: null,
    });

    const res = await call(event, SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.changed).toBe(false);

    const shipments = await db.orm.public.Shipment.where({ orderId }).all();
    expect(shipments).toHaveLength(1);
    expect(shipments[0]?.status).toBe('DRAFT');

    // A second takeover or fulfilment replay must still leave exactly one draft.
    const secondEvent = abacatePayWebhookEvent(orderId);
    await db.orm.public.PaymentWebhookEvent.create({
      id: crypto.randomUUID(),
      provider: 'abacatepay',
      eventId: secondEvent.id,
      eventType: 'transparent.completed',
      orderId,
      receivedAt: new Date(Date.now() - 120_000),
      processedAt: null,
    });
    const secondRes = await call(secondEvent, SECRET);
    expect(secondRes.status).toBe(200);
    const shipmentsAfter = await db.orm.public.Shipment.where({ orderId }).all();
    expect(shipmentsAfter).toHaveLength(1);
  });

  it('makes a confirmation for an order already past AWAITING_PAYMENT a no-op', async () => {
    const orderId = await seedOrder('SEPARATING');
    const res = await call(abacatePayWebhookEvent(orderId), SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.changed).toBe(false);
    expect(json.data.status).toBe('SEPARATING');
  });
});

describe('Admin manual transition regression (customer-order-lifecycle × admin-orders)', () => {
  it('still blocks an admin from PATCHing an order out of AWAITING_PAYMENT', async () => {
    const email = `admin-webhook-regress-${crypto.randomUUID()}@test.com`;
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email,
      name: 'Regress Admin',
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      role: 'ADMIN',
      updatedAt: new Date(),
    });
    await AuthService.requestAdminMFA(email, ADMIN_PASSWORD, '127.0.0.1');
    const { accessToken } = await AuthService.verifyAdminMFA(email, ADMIN_PASSWORD, MFA_CODE, '127.0.0.1');

    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await adminOrderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'PAYMENT_APPROVED' }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(res.status).toBe(400);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });
});
