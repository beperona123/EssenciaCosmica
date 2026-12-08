import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import { abacatePayWebhookPost, mockChargeIdFor, payMockCharge } from '../abacatepayWebhookEvent';
import type { APIResponse, Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const BUYER_PASSWORD = 'StrongPassword123!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const WEBHOOK_SECRET = process.env.SUPERFRETE_WEBHOOK_SECRET ?? 'test-superfrete-webhook-secret';

// One tagged run of seed data per spec file, so parallel e2e suites don't collide.
const RUN = crypto.randomUUID().slice(0, 8);

function cookiesFrom(res: APIResponse) {
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

function signWebhook(body: unknown): { raw: string; signature: string } {
  const raw = JSON.stringify(body);
  const signature = crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  return { raw, signature };
}

async function createAdmin(): Promise<string> {
  const email = `admin-shiptrack-e2e-${RUN}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Tracking Admin',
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

async function signInBuyer(page: Page, email: string): Promise<void> {
  const res = await page.request.post('/api/auth/login', { data: { email, password: BUYER_PASSWORD } });
  expect(res.status()).toBe(200);
  await page.context().addCookies(cookiesFrom(res));
}

/** An `AWAITING_PAYMENT` order with every fixture both NF-e emission and shipment drafting need: a fiscally-classified, launched (ACTIVE-batch) product, an item, an address, a locked quote. */
async function seedDispatchableOrder(): Promise<{ orderId: string; buyerEmail: string }> {
  const orderId = crypto.randomUUID();
  const buyerEmail = `buyer-shiptrack-e2e-${RUN}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email: buyerEmail,
    name: 'Cliente Rastreio E2E',
    passwordHash: await hashPassword(BUYER_PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const user = await db.orm.public.User.where({ email: buyerEmail }).first();
  const userId = user!.id;

  // `AuthService.isProfileComplete` requires cpf + phone + at least one
  // Address row — without one, login redirects to /completar-perfil.
  await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId,
    cep: '20040020',
    street: 'Rua B',
    number: '10',
    district: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
    isMain: true,
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: `Óleo Rastreio E2E ${RUN}`,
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

  return { orderId, buyerEmail };
}

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: `Óleo Rastreio E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('Shipment tracking webhooks', () => {
  test('a simulated order.posted webhook ships the order and shows tracking in the profile; order.delivered then delivers it', async ({ page }) => {
    const { orderId, buyerEmail } = await seedDispatchableOrder();

    const adminEmail = await createAdmin();
    await signInAdmin(page, adminEmail);
    await configureStore(page);

    // "Approve payment" the same way the real AbacatePay webhook would —
    // drafts a shipment via FulfilmentOrchestrator.
    await payMockCharge(orderId);
    const paymentWebhookRes = await page.request.post(...abacatePayWebhookPost(orderId, process.env.ABACATEPAY_WEBHOOK_SECRET ?? 'test-abacatepay-webhook-secret'));
    expect(paymentWebhookRes.status()).toBe(200);

    const draftShipment = await db.orm.public.Shipment.where({ orderId }).first();
    expect(draftShipment?.status).toBe('DRAFT');

    // Entering separation is what requests the NF-e (nfe-at-dispatch).
    const separatingRes = await page.request.patch(`/api/admin/orders/${orderId}`, { data: { status: 'SEPARATING' } });
    expect(separatingRes.status()).toBe(200);

    // Dispatch it (stubbed SuperFrete — MOCK_SUPERFRETE on the webServer) so
    // the shipment carries a real superfreteOrderId + trackingCode, exactly
    // as a real dispatch would.
    await page.goto(`/admin/orders/${orderId}`);
    await expect(page.getByText('Autorizada')).toBeVisible();

    const confirmPackagingRes = await page.request.post(`/api/admin/shipments/${draftShipment!.id}/confirm-packaging`);
    expect(confirmPackagingRes.status()).toBe(200);
    await page.reload();

    const dispatchButton = page.getByRole('button', { name: 'Despachar' });
    await expect(dispatchButton).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/shipments/dispatch') && r.status() === 200),
      dispatchButton.click(),
    ]);
    await expect(page.getByText('Etiqueta comprada')).toBeVisible();

    const dispatched = await db.orm.public.Shipment.where({ orderId }).first();
    expect(dispatched?.status).toBe('LABEL_PURCHASED');
    const superfreteOrderId = dispatched!.superfreteOrderId!;
    expect(superfreteOrderId).toBeTruthy();
    const trackingCode = dispatched!.trackingCode!;
    expect(trackingCode).toBeTruthy();

    // Simulate the carrier's "posted" webhook — a valid X-ME-Signature over
    // the exact raw body.
    const postedEvent = {
      event: 'order.posted',
      data: { id: superfreteOrderId, status: 'posted', tracking: trackingCode, posted_at: new Date().toISOString() },
    };
    const { raw: postedRaw, signature: postedSignature } = signWebhook(postedEvent);
    const postedRes = await page.request.post('/api/webhooks/superfrete', {
      headers: { 'content-type': 'application/json', 'x-me-signature': postedSignature },
      data: postedRaw,
    });
    expect(postedRes.status()).toBe(200);
    const postedJson = await postedRes.json();
    expect(postedJson.ok).toBe(true);

    const orderAfterPosted = await db.orm.public.Order.where({ id: orderId }).first();
    expect(orderAfterPosted?.status).toBe('SHIPPED');
    expect(orderAfterPosted?.postedAt).toBeTruthy();

    // The buyer sees the tracking code and a rastreio link in their profile.
    await signInBuyer(page, buyerEmail);
    await page.goto('/perfil');
    await page.getByRole('link', { name: 'Meus Pedidos' }).click();
    await expect(page.getByText('Enviado')).toBeVisible();
    await page.getByRole('link', { name: 'Detalhes' }).click();
    await expect(page.getByText(trackingCode)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Rastrear pedido' })).toBeVisible();
    // Once an authorized NF-e exists, the DANFE link replaces the pending-email notice.
    await expect(page.getByRole('link', { name: 'Ver nota fiscal' })).toHaveAttribute('href', /.+/);
    await expect(page.getByText('A nota fiscal será enviada por e-mail assim que for emitida.')).toBeHidden();

    // Simulate the carrier's "delivered" webhook.
    const deliveredEvent = {
      event: 'order.delivered',
      data: { id: superfreteOrderId, status: 'delivered', tracking: trackingCode, delivered_at: new Date().toISOString() },
    };
    const { raw: deliveredRaw, signature: deliveredSignature } = signWebhook(deliveredEvent);
    const deliveredRes = await page.request.post('/api/webhooks/superfrete', {
      headers: { 'content-type': 'application/json', 'x-me-signature': deliveredSignature },
      data: deliveredRaw,
    });
    expect(deliveredRes.status()).toBe(200);

    const orderAfterDelivered = await db.orm.public.Order.where({ id: orderId }).first();
    expect(orderAfterDelivered?.status).toBe('DELIVERED');
  });
});
