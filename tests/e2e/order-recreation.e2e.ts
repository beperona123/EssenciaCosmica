import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { APIResponse, Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';
import { expectHydrated } from './hydration';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const BUYER_PASSWORD = 'StrongPassword123!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

// One tagged run of seed data per spec file, so parallel e2e suites don't collide.
const RUN = crypto.randomUUID().slice(0, 8);

function cookiesFrom(res: APIResponse) {
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

async function createAdmin(): Promise<string> {
  const email = `admin-recreate-e2e-${RUN}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Recreate Admin',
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

async function signInBuyer(page: Page, email: string): Promise<void> {
  const res = await page.request.post('/api/auth/login', { data: { email, password: BUYER_PASSWORD } });
  expect(res.status()).toBe(200);
  await page.context().addCookies(cookiesFrom(res));
}

async function stillAnimations(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

/** A `PAYMENT_APPROVED` order with everything the recreate flow and fulfilment need: a fiscally-classified product, an item, an address, a locked quote. */
async function seedPaidOrder(): Promise<{ orderId: string; buyerEmail: string; productName: string }> {
  const orderId = crypto.randomUUID();
  const buyerEmail = `buyer-recreate-e2e-${RUN}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email: buyerEmail,
    name: 'Cliente Recriação E2E',
    passwordHash: await hashPassword(BUYER_PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const user = await db.orm.public.User.where({ email: buyerEmail }).first();
  const userId = user!.id;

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

  const productName = `Óleo Recriação E2E ${RUN}`;
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: productName,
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
    status: 'PAYMENT_APPROVED',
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
    recipientName: 'Cliente Recriação E2E',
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

  return { orderId, buyerEmail, productName };
}

let seededProductName: string | undefined;

test.afterAll(async () => {
  if (!seededProductName) return;
  const rows = await db.orm.public.Product.where({ name: seededProductName }).all();
  for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
});

test.describe('Order recreation', () => {
  test('admin cancels a paid order, recreates it, and the buyer sees the "substituído" link to the new order', async ({ page }) => {
    const { orderId: parentId, buyerEmail, productName } = await seedPaidOrder();
    seededProductName = productName;

    // --- Admin cancels the parent order ---
    const adminEmail = await createAdmin();
    await signInAdmin(page, adminEmail);
    await page.goto(`/admin/orders/${parentId}`);
    await stillAnimations(page);

    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Cancelado' }).click();
    await page.getByPlaceholder('Motivo do cancelamento (obrigatório)').fill('Pagamento com endereço incorreto');
    await page.getByRole('button', { name: /atualizar/i }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${parentId}`) && r.request().method() === 'PATCH' && r.status() === 200),
      page.getByRole('dialog').getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/status atualizado com sucesso/i)).toBeVisible();

    // --- Admin recreates it ---
    // Client-side button: a click before hydration is lost, so wait for React before opening the dialog.
    await expectHydrated(page.getByRole('button', { name: 'Recriar pedido' }));
    await page.getByRole('button', { name: 'Recriar pedido' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/recriar este pedido/i);
    await dialog.getByRole('button', { name: /confirmar/i }).click();

    // State, not the response: the page moves to the recreated order's URL once the recreate request succeeded.
    await expect(page).toHaveURL(new RegExp(`/admin/orders/(?!${parentId}$)[^/]+$`));
    const newOrderId = new URL(page.url()).pathname.split('/').pop() as string;
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${newOrderId}$`));
    await expect(page.getByText('Pagamento Aprovado').first()).toBeVisible();

    const parent = await db.orm.public.Order.where({ id: parentId }).first();
    expect(parent?.status).toBe('REPLACED');
    expect(parent?.replacedByOrderId).toBe(newOrderId);

    const child = await db.orm.public.Order.where({ id: newOrderId }).first();
    expect(child?.status).toBe('PAYMENT_APPROVED');
    expect(child?.recreatedFromOrderId).toBe(parentId);
    expect(Number(child?.total)).toBe(115);

    const childItems = await db.orm.public.OrderItem.where({ orderId: newOrderId }).all();
    expect(childItems).toHaveLength(1);
    expect(Number(childItems[0].price)).toBe(100);

    const childAddress = await db.orm.public.OrderShippingAddress.where({ orderId: newOrderId }).first();
    expect(childAddress?.cep).toBe('20040020');
    expect(childAddress?.state).toBe('RJ');

    // --- The buyer sees the "substituído" link on the parent, and it opens the new order ---
    await signInBuyer(page, buyerEmail);
    await page.goto('/perfil');
    await page.getByRole('link', { name: 'Meus Pedidos' }).click();

    // Both the parent (now REPLACED) and its recreated child belong to this
    // buyer, so scope to the parent's own row card before clicking its
    // "Detalhes" button.
    const orderRows = page.locator('div.bg-surface.border-outline');
    const parentRow = orderRows.filter({ hasText: `Pedido ${parentId}` });
    await expect(parentRow).toHaveCount(1);
    await parentRow.getByRole('link', { name: 'Detalhes' }).click();
    await expect(page.getByText('Pedido substituído')).toBeVisible();

    const viewReplacementLink = page.getByRole('button', { name: `ver pedido #${newOrderId}` });
    await expect(viewReplacementLink).toBeVisible();
    await viewReplacementLink.click();

    await expect(page.getByText(`Pedido ${newOrderId}`).filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Pagamento Aprovado').first()).toBeVisible();
    await expect(page.getByText(productName).filter({ visible: true }).first()).toBeVisible();
  });
});
