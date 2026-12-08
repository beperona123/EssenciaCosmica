import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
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
  const email = `admin-shipdispatch-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Shipment Admin',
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

/**
 * `relock`/`emitForOrder`/`dispatch` now fail closed via `assertConfigured()`
 * (see launch-readiness-seeding) — give the store a complete, non-placeholder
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

/** An `AWAITING_PAYMENT` order with every fixture both NF-e emission and shipment drafting need: a fiscally-classified, launched (ACTIVE-batch) product, an item, an address, a locked quote. */
async function seedDispatchableOrder(quotePrice = '15.00'): Promise<string> {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-shipdispatch-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`,
    name: 'Cliente Envio E2E',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: `Óleo Envio E2E ${RUN}`,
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
    pixChargeId: mockChargeIdFor(orderId),
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100.00',
    shipping: quotePrice,
    discount: '0.00',
    total: (100 + Number(quotePrice)).toFixed(2),
    updatedAt: new Date(),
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

  const quoteId = crypto.randomUUID();
  await db.orm.public.ShippingQuote.create({
    id: quoteId,
    orderId,
    source: 'SUPERFRETE_LIVE',
    fromCep: '01310100',
    toCep: '20040020',
    serviceId: 1,
    serviceName: 'PAC',
    price: quotePrice,
    insuranceValue: '100.00',
    packedWeightGrams: 500,
    packedHeightMm: 200,
    packedWidthMm: 200,
    packedLengthMm: 250,
    isEstimated: false,
    lockedAt: new Date(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    createdAt: new Date(),
  });
  await db.orm.public.Order.where({ id: orderId }).update({ shippingQuoteId: quoteId });

  return orderId;
}

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: `Óleo Envio E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('Shipment dispatch', () => {
  test.describe.configure({ mode: 'serial' });

  test('approving payment drafts a shipment, and the admin can despachar it to a purchased label', async ({ page }) => {
    const orderId = await seedDispatchableOrder();

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    await configureStore(page);

    // "Approve payment" the same way the real AbacatePay webhook would —
    // this triggers FulfilmentOrchestrator.onPaymentApproved: quote relock
    // and shipment draft (MOCK_SUPERFRETE / MOCK_DADOSJAH, both set on the
    // webServer, make this deterministic).
    await payMockCharge(orderId);
    const webhookRes = await page.request.post(...abacatePayWebhookPost(orderId, WEBHOOK_SECRET));
    expect(webhookRes.status()).toBe(200);
    const webhookJson = await webhookRes.json();
    expect(webhookJson.changed).toBe(true);

    const shipmentAfterWebhook = await db.orm.public.Shipment.where({ orderId }).first();
    expect(shipmentAfterWebhook?.status).toBe('DRAFT');

    // Entering separation is what requests the NF-e (nfe-at-dispatch).
    const separatingRes = await page.request.patch(`/api/admin/orders/${orderId}`, { data: { status: 'SEPARATING' } });
    expect(separatingRes.status()).toBe(200);

    // The admin order detail's GET reconciles a stale PROCESSING NF-e
    // lazily on every read (no cron running in this e2e process) — the
    // first page load is what actually authorizes it, unblocking dispatch.
    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Autorizada')).toBeVisible();
    await expect(page.getByText('Rascunho')).toBeVisible();

    // Packaging review (design D8) is a separate admin checkpoint —
    // covered end-to-end by shipment-packaging-review.e2e.ts. Confirm it
    // here directly so this spec stays focused on the dispatch flow itself.
    const confirmPackagingRes = await page.request.post(`/api/admin/shipments/${shipmentAfterWebhook!.id}/confirm-packaging`);
    expect(confirmPackagingRes.status()).toBe(200);
    await page.reload();

    const dispatchButton = page.getByRole('button', { name: 'Despachar' });
    await expect(dispatchButton).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/shipments/dispatch') && r.status() === 200),
      dispatchButton.click(),
    ]);

    await expect(page.getByText('Etiqueta comprada')).toBeVisible();

    const shipment = await db.orm.public.Shipment.where({ orderId }).first();
    expect(shipment?.status).toBe('LABEL_PURCHASED');
    expect(shipment?.trackingCode).toBeTruthy();
  });

  test('dispatch blocked by WALLET_LOW_BALANCE shows plain language message and recharge link', async ({ page }) => {
    const orderId = await seedDispatchableOrder('1500.00');

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    await configureStore(page);

    await payMockCharge(orderId);
    const webhookRes = await page.request.post(...abacatePayWebhookPost(orderId, WEBHOOK_SECRET));
    expect(webhookRes.status()).toBe(200);

    const shipmentAfterWebhook = await db.orm.public.Shipment.where({ orderId }).first();
    expect(shipmentAfterWebhook?.status).toBe('DRAFT');

    const separatingRes = await page.request.patch(`/api/admin/orders/${orderId}`, { data: { status: 'SEPARATING' } });
    expect(separatingRes.status()).toBe(200);

    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Autorizada')).toBeVisible();

    const confirmPackagingRes = await page.request.post(`/api/admin/shipments/${shipmentAfterWebhook!.id}/confirm-packaging`);
    expect(confirmPackagingRes.status()).toBe(200);
    await page.reload();

    const dispatchButton = page.getByRole('button', { name: 'Despachar' });
    await expect(dispatchButton).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/shipments/dispatch') && r.status() === 200),
      dispatchButton.click(),
    ]);

    await expect(page.getByText(/Saldo insuficiente na carteira SuperFrete/i)).toBeVisible();
    const rechargeLink = page.getByRole('link', { name: 'Recarregar carteira' });
    await expect(rechargeLink).toBeVisible();
    await expect(rechargeLink).toHaveAttribute('href', 'https://sandbox.superfrete.com/#/account/credits');

    // Confirm it never showed the old raw error code
    await expect(page.getByText('Despacho bloqueado: WALLET_LOW_BALANCE.')).not.toBeVisible();

    const shipment = await db.orm.public.Shipment.where({ orderId }).first();
    expect(shipment?.status).toBe('DRAFT');
  });
});
