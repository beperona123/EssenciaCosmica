import crypto from 'crypto';
import { test, expect } from './fixtures';
import { abacatePayWebhookPost, mockChargeIdFor, payMockCharge } from '../abacatepayWebhookEvent';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const WEBHOOK_SECRET = process.env.ABACATEPAY_WEBHOOK_SECRET ?? 'test-abacatepay-webhook-secret';

// One tagged run of seed data per spec file, so parallel e2e suites don't collide.
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-nfe-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E NFe Admin',
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  return email;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/admin/login');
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

/**
 * `emitForOrder` now fails closed via `assertConfigured()` (see
 * launch-readiness-seeding) — give the store a complete, non-placeholder
 * configuration through the real admin API (so the webServer's own
 * `store-config.service` cache picks it up) before triggering anything that
 * relies on it.
 */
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

/**
 * An `AWAITING_PAYMENT` order with every fixture `FiscalService.buildNfePayload`
 * needs; its one item's batch is `ACTIVE` unless `batchStatus` says otherwise.
 */
async function seedFiscalOrder(batchStatus: 'ACTIVE' | 'PRE_SALE' = 'ACTIVE'): Promise<string> {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-nfe-e2e-${RUN}-${orderId.slice(0, 8)}@test.com`,
    name: 'Cliente NFe E2E',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: `Óleo NFe E2E ${RUN}`,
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

  await db.orm.public.Order.create({
    id: orderId,
    pixChargeId: mockChargeIdFor(orderId),
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    updatedAt: new Date(),
  });

  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    preSalePrice: batchStatus === 'PRE_SALE' ? '90.00' : null,
    regularPrice: '100.00',
    status: batchStatus,
    createdAt: new Date(),
  });

  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    batchId,
    quantity: 1,
    price: '100.00',
  });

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
    ibge: '3304557',
    createdAt: new Date(),
  });

  await db.orm.public.ShippingQuote.create({
    id: crypto.randomUUID(),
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
    createdAt: new Date(),
  });

  return orderId;
}

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: `Óleo NFe E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

/** "Approve payment" the same way the real AbacatePay webhook would. */
async function approvePayment(page: Page, orderId: string): Promise<void> {
  await payMockCharge(orderId);
  const webhookRes = await page.request.post(...abacatePayWebhookPost(orderId, WEBHOOK_SECRET));
  expect(webhookRes.status()).toBe(200);
  expect((await webhookRes.json()).changed).toBe(true);
}

/** The admin moves the order into separation through the real status route. */
async function moveToSeparating(page: Page, orderId: string): Promise<void> {
  const res = await page.request.patch(`/api/admin/orders/${orderId}`, { data: { status: 'SEPARATING' } });
  expect(res.status()).toBe(200);
}

test.describe('NF-e emission', () => {
  test('payment approval emits nothing; separation emits the NF-e, and the admin order detail shows it authorized with a DANFE link', async ({ page }) => {
    const orderId = await seedFiscalOrder();

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    await configureStore(page);

    await approvePayment(page, orderId);
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);

    // MOCK_DADOSJAH (webServer env) makes the emission deterministic and
    // immediately authorizable via `consult`.
    await moveToSeparating(page, orderId);

    const fiscalDocBeforeAdminView = await db.orm.public.FiscalDocument.where({ orderId }).first();
    expect(fiscalDocBeforeAdminView?.status).toBe('PROCESSING');

    // The admin order detail's GET reconciles a stale PROCESSING document
    // lazily on every read (no cron running in this e2e process) — the
    // first page load is what actually authorizes it.
    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Autorizada')).toBeVisible();

    const danfeLink = page.getByRole('link', { name: 'Ver DANFE' });
    await expect(danfeLink).toBeVisible();
    await expect(danfeLink).toHaveAttribute('href', /.+/);

    const fiscalDoc = await db.orm.public.FiscalDocument.where({ orderId }).first();
    expect(fiscalDoc?.status).toBe('AUTHORIZED');
    expect(fiscalDoc?.chave).toBeTruthy();
    expect(fiscalDoc?.danfeS3Key).toBeTruthy();
  });

  test('a pre-sale item defers emission at separation; the admin emits with "Emitir NF-e"', async ({ page }) => {
    const orderId = await seedFiscalOrder('PRE_SALE');

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    await configureStore(page);

    await approvePayment(page, orderId);
    await moveToSeparating(page, orderId);
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);

    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Nenhuma NF-e emitida para este pedido.')).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${orderId}/nfe`) && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Emitir NF-e' }).click(),
    ]);
    await expect(page.getByText('Nenhuma NF-e emitida para este pedido.')).toBeHidden();

    const docs = await db.orm.public.FiscalDocument.where({ orderId }).all();
    expect(docs).toHaveLength(1);
    expect(docs[0].ref).toBe(`pedido-${orderId}`);
  });
});
