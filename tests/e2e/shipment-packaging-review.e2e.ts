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
  const email = `admin-packreview-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Packaging Review Admin',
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

/**
 * An `AWAITING_PAYMENT` order for a product with NO physical dims set —
 * `ShipmentService.createDraft`'s solver then falls back to one package
 * sized from the quote (`packagingOptionId: null`, shown as "Personalizado"),
 * giving the admin something to actively reassign in this review.
 */
async function seedOrderWithoutProductDims(): Promise<string> {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    // Per call, not just per RUN: both tests in this file seed a buyer, and with one
    // worker they share the module (and RUN).
    email: `buyer-packreview-e2e-${RUN}-${userId.slice(0, 8)}@test.com`,
    name: 'Cliente Revisão E2E',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: `Óleo Revisão E2E ${RUN}`,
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
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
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
    price: '15.00',
    insuranceValue: '100.00',
    packedWeightGrams: 500,
    packedHeightMm: 200,
    packedWidthMm: 200,
    packedLengthMm: 250,
    isEstimated: false,
    lockedAt: new Date(),
    createdAt: new Date(),
  });
  await db.orm.public.Order.where({ id: orderId }).update({ shippingQuoteId: quoteId });

  return orderId;
}

async function seedPackagingOption(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.PackagingOption.create({
    id,
    name: `Caixa Revisão E2E ${RUN}`,
    innerHeightMm: 160,
    innerWidthMm: 160,
    innerLengthMm: 250,
    maxWeightGrams: 5000,
    emptyWeightGrams: 80,
    isActive: true,
    sortOrder: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return id;
}

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: `Óleo Revisão E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
  for (const name of [`Caixa Revisão E2E ${RUN}`, `Caixa Criada No Meio Da Revisão ${RUN}`]) {
    await db.orm.public.PackagingOption.where({ name }).all().then(async (rows) => {
      for (const o of rows) await db.orm.public.PackagingOption.where({ id: o.id }).delete().catch(() => {});
    });
  }
});

test.describe('Shipment packaging review', () => {
  test('admin reviews the solver package choice, reassigns it, confirms, and dispatch proceeds', async ({ page }) => {
    const orderId = await seedOrderWithoutProductDims();
    const packagingOptionId = await seedPackagingOption();

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    await configureStore(page);

    await payMockCharge(orderId);

    const webhookRes = await page.request.post(...abacatePayWebhookPost(orderId, WEBHOOK_SECRET));
    expect(webhookRes.status()).toBe(200);

    const shipment = await db.orm.public.Shipment.where({ orderId }).first();
    expect(shipment?.status).toBe('DRAFT');
    expect(shipment?.packagingConfirmedAt).toBeNull();

    // Entering separation is what requests the NF-e dispatch needs (nfe-at-dispatch).
    const separatingRes = await page.request.patch(`/api/admin/orders/${orderId}`, { data: { status: 'SEPARATING' } });
    expect(separatingRes.status()).toBe(200);

    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Personalizado')).toBeVisible();

    // Despachar is blocked with a visible reason until packaging is confirmed.
    await expect(page.getByText('Confirme a embalagem antes de despachar.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Despachar' })).toBeDisabled();

    await page.getByRole('button', { name: 'Editar' }).click();
    // This package is "Personalizado" (no packagingOptionId), so the edit
    // UI opens in manual-dims mode — switch to the catalog picker first.
    await page.getByRole('button', { name: 'Usar caixa do catálogo' }).click();
    await page.getByRole('combobox', { name: 'Caixa do catálogo' }).click();
    await page.getByRole('option', { name: new RegExp(`Caixa Revisão E2E ${RUN}`) }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/packages/') && r.status() === 200),
      page.getByRole('button', { name: 'Salvar' }).click(),
    ]);

    await expect(page.getByText(`Caixa Revisão E2E ${RUN}`)).toBeVisible();

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/confirm-packaging') && r.status() === 200),
      page.getByRole('button', { name: 'Confirmar embalagem' }).click(),
    ]);

    await expect(page.getByText('Confirme a embalagem antes de despachar.')).not.toBeVisible();
    const dispatchButton = page.getByRole('button', { name: 'Despachar' });
    await expect(dispatchButton).toBeEnabled();

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/shipments/dispatch') && r.status() === 200),
      dispatchButton.click(),
    ]);

    await expect(page.getByText('Etiqueta comprada')).toBeVisible();

    const finalShipment = await db.orm.public.Shipment.where({ orderId }).first();
    expect(finalShipment?.status).toBe('LABEL_PURCHASED');

    const finalPackages = await db.orm.public.ShipmentPackage.where({ shipmentId: finalShipment!.id }).all();
    expect(finalPackages[0]?.packagingOptionId).toBe(packagingOptionId);
  });

  test('creating a missing packaging option in a new tab does not lose the review, and the new option is selectable without a reload', async ({ page }) => {
    const orderId = await seedOrderWithoutProductDims();
    const newBoxName = `Caixa Criada No Meio Da Revisão ${RUN}`;

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    await configureStore(page);

    await payMockCharge(orderId);

    const webhookRes = await page.request.post(...abacatePayWebhookPost(orderId, WEBHOOK_SECRET));
    expect(webhookRes.status()).toBe(200);

    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Personalizado')).toBeVisible();

    await page.getByRole('button', { name: 'Editar' }).click();
    await page.getByRole('button', { name: 'Usar caixa do catálogo' }).click();

    const newTabAffordance = page.getByRole('link', { name: 'criar nova opção de embalagem' });
    await expect(newTabAffordance).toHaveAttribute('target', '_blank');

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      newTabAffordance.click(),
    ]);
    await popup.waitForLoadState();
    await expect(popup).toHaveURL(/\/admin\/packaging\/new/);

    // The original review tab is untouched — still on the order page, still mid-edit.
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${orderId}$`));
    await expect(page.getByRole('button', { name: 'Salvar' })).toBeVisible();
    await expect(page.getByLabel('Caixa do catálogo')).toBeVisible();

    await popup.getByLabel('Nome *').fill(newBoxName);
    await popup.getByLabel('Altura *').fill('120');
    await popup.getByLabel('Largura *').fill('120');
    await popup.getByLabel('Comprimento *').fill('200');
    await popup.getByLabel('Peso máximo (caixa + itens) *').fill('4000');
    await popup.getByRole('button', { name: /salvar embalagem/i }).click();
    const createDialog = popup.getByRole('dialog');
    await expect(createDialog).toContainText(/criar embalagem/i);
    await Promise.all([
      popup.waitForResponse((r) => r.url().endsWith('/api/admin/packaging') && r.request().method() === 'POST' && r.status() === 201),
      createDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await popup.close();

    // Back on the review tab, without a reload: the picker refetches when
    // opened (design D9 / the "fresh on open" requirement), so the new
    // option becomes selectable immediately.
    await page.getByRole('combobox', { name: 'Caixa do catálogo' }).click();
    await expect(page.getByRole('option', { name: new RegExp(newBoxName) })).toBeVisible();
  });
});
