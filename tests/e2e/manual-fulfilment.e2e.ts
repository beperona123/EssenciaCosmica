import crypto from 'crypto';
import { test, expect } from './fixtures';
import { abacatePayWebhookPost, mockChargeIdFor, payMockCharge } from '../abacatepayWebhookEvent';
import { danfePdfBytes, nfeProcXml, NFE_PROC_CHAVE } from '../nfeProcFixture';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';
import { expectHydrated } from './hydration';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const ABACATEPAY_WEBHOOK_SECRET = process.env.ABACATEPAY_WEBHOOK_SECRET ?? 'test-abacatepay-webhook-secret';
const SUPERFRETE_WEBHOOK_SECRET = process.env.SUPERFRETE_WEBHOOK_SECRET ?? 'test-superfrete-webhook-secret';

// One tagged run of seed data per spec file, so parallel e2e suites don't collide.
const RUN = crypto.randomUUID().slice(0, 8);

// With `fullyParallel` each test may run in its own worker, and every worker loads this module on its own:
// the orders seeded here are this worker's, and `afterAll` removes only what hangs off them. Deleting by the
// fixed chaves instead would remove the NF-e a sibling worker has just attached (dispatch then answers 409).
const seededOrderIds: string[] = [];

function signWebhook(body: unknown): { raw: string; signature: string } {
  const raw = JSON.stringify(body);
  const signature = crypto.createHmac('sha256', SUPERFRETE_WEBHOOK_SECRET).update(raw).digest('hex');
  return { raw, signature };
}

async function createAdmin(): Promise<string> {
  // Unique per call: both tests of this file create an admin in the same worker.
  const email = `admin-manual-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Manual Admin',
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  return email;
}

async function signInAdmin(page: Page, email: string): Promise<void> {
  await page.goto('/admin/login');
  await expectHydrated(page.locator('#admin-email'));
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(ADMIN_PASSWORD);
  await page.locator('#admin-login-submit').click();
  await expect(page.locator('#admin-mfa-code')).toBeVisible();
  await page.locator('#admin-mfa-code').fill(MFA_CODE);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/admin/auth/verify-otp') && r.status() === 200),
    page.locator('#admin-mfa-submit').click(),
  ]);
}

/** The store's CNPJ must be the one in the fixture XML (`nfeProcXml`). */
async function configureStore(page: Page): Promise<void> {
  const res = await page.request.patch('/api/admin/config', {
    data: {
      cnpj: '11222333000181',
      razaoSocial: 'Essência Cósmica Comércio de Cosméticos LTDA',
      inscricaoEstadual: '110042490114',
      logradouro: 'Rua das Flores',
      numero: '123',
      bairro: 'Centro',
      municipio: 'São Paulo',
      cep: '01001000',
      uf: 'SP',
      superFreteFromCep: '01001000',
      superFretePlatformName: 'Essência Cósmica',
      superFreteContactEmail: 'contato@essenciacosmica.com',
    },
  });
  expect(res.status()).toBe(200);
}

/** An `AWAITING_PAYMENT` R$ 115,00 order for CPF 123.456.789-09 — what the fixture XML describes. */
async function seedOrder(tag = 'a'): Promise<string> {
  const orderId = crypto.randomUUID();
  seededOrderIds.push(orderId);
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-manual-e2e-${RUN}-${tag}@test.com`,
    name: 'Maria Silva',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: `Óleo Manual E2E ${RUN}`,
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
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    regularPrice: '100.00',
    status: 'ACTIVE',
    createdAt: new Date(),
  });

  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    pixChargeId: mockChargeIdFor(orderId),
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId, productId, batchId, quantity: 1, price: '100.00' });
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
  const quoteId = crypto.randomUUID();
  await db.orm.public.ShippingQuote.create({
    id: quoteId,
    orderId,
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
    isEstimated: false,
    lockedAt: new Date(),
    createdAt: new Date(),
  });
  await db.orm.public.Order.where({ id: orderId }).update({ shippingQuoteId: quoteId });
  return orderId;
}

// A different valid-format chave for the failed-emission scenario, so the two tests never share one.
const FAILED_FLOW_CHAVE = '35261011222333000181550010000000401123456789';

/**
 * A test's own fixed chave, freed before it attaches: the attach refuses a chave any document records, and a
 * document left behind by an interrupted run would otherwise block it. Only that test's chave, never a sibling's.
 */
async function freeChave(chave: string): Promise<void> {
  await db.orm.public.FiscalDocument.where({ ref: `manual-${chave}` }).delete().catch(() => {});
}

test.afterAll(async () => {
  for (const orderId of seededOrderIds) {
    await db.orm.public.FiscalDocument.where({ orderId }).delete().catch(() => {});
  }
  await db.orm.public.Product.where({ name: `Óleo Manual E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('Manual fulfilment', () => {
  test('attach an NF-e issued outside the system, record a SuperFrete-panel dispatch, and a signed order.delivered delivers it', async ({ page }) => {
    const orderId = await seedOrder();
    const superfreteOrderId = `sf-panel-${RUN}`;
    await freeChave(NFE_PROC_CHAVE);

    await signInAdmin(page, await createAdmin());
    await configureStore(page);

    // Paid the way AbacatePay confirms it: drafts the shipment, emits no NF-e.
    await payMockCharge(orderId);
    const paid = await page.request.post(...abacatePayWebhookPost(orderId, ABACATEPAY_WEBHOOK_SECRET));
    expect(paid.status()).toBe(200);

    // 1. Attach the NF-e issued in the government's emitter: XML + DANFE.
    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Nenhuma NF-e emitida para este pedido.')).toBeVisible();
    await page.getByRole('button', { name: 'Anexar NF-e emitida por fora' }).click();
    await page.getByLabel('XML da NF-e (obrigatório)').setInputFiles({
      name: 'nfe.xml',
      mimeType: 'text/xml',
      buffer: Buffer.from(nfeProcXml(), 'utf8'),
    });
    await page.getByLabel('DANFE em PDF (obrigatório)').setInputFiles({
      name: 'danfe.pdf',
      mimeType: 'application/pdf',
      buffer: danfePdfBytes(),
    });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${orderId}/nfe/manual`) && r.status() === 201),
      page.getByRole('button', { name: 'Anexar NF-e' }).click(),
    ]);
    await expect(page.getByText('Emitida fora do sistema')).toBeVisible();
    await expect(page.getByText('Autorizada')).toBeVisible();

    // 2. "Despachei por fora" with the label's SuperFrete order number.
    // Client-side button: a click before hydration is lost, so wait for React before opening the form.
    await expectHydrated(page.getByRole('button', { name: 'Despachei por fora' }));
    await page.getByRole('button', { name: 'Despachei por fora' }).click();
    await page.getByLabel('ID interno do pedido na SuperFrete').fill(superfreteOrderId);
    await page.getByRole('button', { name: 'Registrar despacho' }).click();
    // The form shows this toast only after the dispatch-external request succeeded, and closes itself.
    await expect(page.getByText('Despacho registrado. O comprador foi avisado por e-mail.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Despachei por fora' })).toBeHidden();

    const shipped = await db.orm.public.Order.where({ id: orderId }).first();
    expect(shipped?.status).toBe('SHIPPED');
    const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
    expect(shipment?.superfreteOrderId).toBe(superfreteOrderId);
    expect(shipment?.status).toBe('POSTED');

    // 3. SuperFrete keeps tracking the panel label: a signed order.delivered delivers the order.
    const { raw, signature } = signWebhook({
      event: 'order.delivered',
      data: { id: superfreteOrderId, status: 'delivered', tracking: shipment?.trackingCode, delivered_at: new Date().toISOString() },
    });
    const delivered = await page.request.post('/api/webhooks/superfrete', {
      headers: { 'content-type': 'application/json', 'x-me-signature': signature },
      data: raw,
    });
    expect(delivered.status()).toBe(200);
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('DELIVERED');
  });

  test('a failed provider emission shows the failure copy; the admin attaches a manual NF-e and the order dispatches', async ({ page }) => {
    const orderId = await seedOrder('failed');
    await freeChave(FAILED_FLOW_CHAVE);

    await signInAdmin(page, await createAdmin());
    await configureStore(page);

    await payMockCharge(orderId);
    const paid = await page.request.post(...abacatePayWebhookPost(orderId, ABACATEPAY_WEBHOOK_SECRET));
    expect(paid.status()).toBe(200);

    // The provider refused the emission (e.g. "Saldo insuficiente"): the document is ERROR.
    await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId,
      ref: `failed-${RUN}`,
      status: 'ERROR',
      source: 'PROVIDER',
      sefazMessage: 'Saldo insuficiente para emitir a NF-e.',
      emissionRequestedAt: new Date(),
      updatedAt: new Date(),
    });

    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Não conseguiu ser emitida. Tente emitir manualmente.')).toBeVisible();
    await expect(page.getByText('Saldo insuficiente para emitir a NF-e.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reemitir' })).toBeVisible();

    // The admin issues it in the government's emitter and attaches it.
    await page.getByRole('button', { name: 'Anexar NF-e emitida por fora' }).click();
    await page.getByLabel('XML da NF-e (obrigatório)').setInputFiles({
      name: 'nfe.xml',
      mimeType: 'text/xml',
      buffer: Buffer.from(nfeProcXml({ chave: FAILED_FLOW_CHAVE }), 'utf8'),
    });
    await page.getByLabel('DANFE em PDF (obrigatório)').setInputFiles({
      name: 'danfe.pdf',
      mimeType: 'application/pdf',
      buffer: danfePdfBytes(FAILED_FLOW_CHAVE),
    });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${orderId}/nfe/manual`) && r.status() === 201),
      page.getByRole('button', { name: 'Anexar NF-e' }).click(),
    ]);
    await expect(page.getByText('Emitida fora do sistema')).toBeVisible();
    await expect(page.getByText('Autorizada')).toBeVisible();
    await expect(page.getByText('Não conseguiu ser emitida. Tente emitir manualmente.')).toBeHidden();

    // Dispatch is now allowed: the NF-e is authorized.
    await page.getByRole('button', { name: 'Despachei por fora' }).click();
    await page.getByLabel('ID interno do pedido na SuperFrete').fill(`sf-failed-${RUN}`);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${orderId}/dispatch-external`) && r.status() === 200),
      page.getByRole('button', { name: 'Registrar despacho' }).click(),
    ]);
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
  });
});
