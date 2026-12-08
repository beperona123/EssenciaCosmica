import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

// One tagged run of seed data per spec file, so assertions can scope to rows
// this file created and parallel e2e suites don't collide.
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-orders-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Orders Admin',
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

async function stillAnimations(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

let productId: string;
let customerId: string;
let customerName: string;

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: `Óleo E2E ${RUN}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'The Star',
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
    price: '50',
    stock: 100,
    updatedAt: new Date(),
  });
  return id;
}

async function seedCustomer(): Promise<{ id: string; name: string }> {
  const id = crypto.randomUUID();
  const name = `Cliente ${RUN}`;
  await db.orm.public.User.create({
    id,
    email: `c-${id}@test.com`,
    name,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  return { id, name };
}

interface SeedPromotion {
  name: string;
  code: string | null;
  discountType: 'PERCENTAGE' | 'FIXED';
  value: string;
  targetType: 'CART_TOTAL' | 'SPECIFIC_PRODUCT';
  appliedAmount: string;
}

import { OrderStatus } from '../../src/lib/constants/order-status';
import { testCategoryId } from './category-fixture';

/** Seeds an order with one item and a time-ordered status history up to `status`. */
async function seedOrder(opts: {
  status: OrderStatus;
  createdAt: Date;
  history: Array<{ status: OrderStatus; at: Date }>;
  promotions?: SeedPromotion[];
}): Promise<string> {
  // The run tag trails the id so the admin list's id search (`q`) narrows to this spec's orders
  // (the list is every order, newest first, 20 per page); the 8-char prefix stays unique per order.
  const id = `${crypto.randomUUID()}-${RUN}`;
  const discount = (opts.promotions ?? []).reduce((sum, p) => sum + Number(p.appliedAmount), 0);
  await db.orm.public.Order.create({
    id,
    userId: customerId,
    status: opts.status,
    subtotal: '100',
    shipping: '20',
    discount: discount.toFixed(2),
    total: (100 + 20 - discount).toFixed(2),
    createdAt: opts.createdAt,
    updatedAt: opts.createdAt,
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId: id,
    productId,
    quantity: 2,
    price: '50',
  });
  for (const h of opts.history) {
    await db.orm.public.OrderStatusHistory.create({
      id: crypto.randomUUID(),
      orderId: id,
      status: h.status,
      createdAt: h.at,
    });
  }
  for (const [i, p] of (opts.promotions ?? []).entries()) {
    await db.orm.public.OrderPromotion.create({
      id: crypto.randomUUID(),
      orderId: id,
      promotionId: null,
      code: p.code,
      name: p.name,
      discountType: p.discountType,
      value: p.value,
      targetType: p.targetType,
      appliedAmount: p.appliedAmount,
      createdAt: new Date(opts.createdAt.getTime() + i * 1000),
    });
  }
  return id;
}

let awaitingId: string;
let approvedId: string;
let producingId: string;
let promoOrderId: string;
/** Order ids created inside individual tests (e.g. a recreated order) — cleaned up alongside the fixture orders in `afterAll`. */
const extraOrderIds: string[] = [];

test.beforeAll(async () => {
  productId = await seedProduct();
  const c = await seedCustomer();
  customerId = c.id;
  customerName = c.name;

  awaitingId = await seedOrder({
    status: 'AWAITING_PAYMENT',
    createdAt: new Date('2026-02-01T10:00:00Z'),
    history: [{ status: 'AWAITING_PAYMENT', at: new Date('2026-02-01T10:00:00Z') }],
  });
  approvedId = await seedOrder({
    status: 'PAYMENT_APPROVED',
    createdAt: new Date('2026-02-10T10:00:00Z'),
    history: [
      { status: 'AWAITING_PAYMENT', at: new Date('2026-02-10T10:00:00Z') },
      { status: 'PAYMENT_APPROVED', at: new Date('2026-02-10T12:00:00Z') },
    ],
  });
  producingId = await seedOrder({
    status: 'SEPARATING',
    createdAt: new Date('2026-02-20T10:00:00Z'),
    history: [
      { status: 'AWAITING_PAYMENT', at: new Date('2026-02-20T10:00:00Z') },
      { status: 'PAYMENT_APPROVED', at: new Date('2026-02-20T11:00:00Z') },
      { status: 'SEPARATING', at: new Date('2026-02-20T15:00:00Z') },
    ],
  });
  promoOrderId = await seedOrder({
    status: 'PAYMENT_APPROVED',
    createdAt: new Date('2026-02-25T10:00:00Z'),
    history: [
      { status: 'AWAITING_PAYMENT', at: new Date('2026-02-25T10:00:00Z') },
      { status: 'PAYMENT_APPROVED', at: new Date('2026-02-25T12:00:00Z') },
    ],
    promotions: [
      {
        name: `Boas-vindas ${RUN}`,
        code: `BEMVINDO-${RUN}`,
        discountType: 'PERCENTAGE',
        value: '10',
        targetType: 'CART_TOTAL',
        appliedAmount: '10.00',
      },
      {
        name: `Frete fixo ${RUN}`,
        code: null,
        discountType: 'FIXED',
        value: '5',
        targetType: 'CART_TOTAL',
        appliedAmount: '5.00',
      },
    ],
  });
});

test.afterAll(async () => {
  const ids = [awaitingId, approvedId, producingId, promoOrderId, ...extraOrderIds]
    .map((orderId) => `'${orderId}'`)
    .join(',');
  await executeRawUnsafe(
    `DELETE FROM "OrderStatusHistory" WHERE "orderId" IN (${ids});`,
  );
  await executeRawUnsafe(
    `DELETE FROM "OrderPromotion" WHERE "orderId" IN (${ids});`,
  );
  await executeRawUnsafe(
    `DELETE FROM "OrderItem" WHERE "orderId" IN (${ids});`,
  );
  await executeRawUnsafe(
    `DELETE FROM "Order" WHERE id IN (${ids});`,
  );
  await executeRawUnsafe(`DELETE FROM "Product" WHERE id = '${productId}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE id = '${customerId}';`);
  // Don't close the shared `db` / `prisma` singletons here: a Playwright worker
  // may run another spec afterwards that still needs them. Global teardown and
  // worker exit handle connection cleanup.
});

test.describe('Admin Orders', () => {
  test('lists seeded orders newest-first with the customer name and filters by status', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto('/admin/orders');
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: /pedidos/i })).toBeVisible();

    // Orders other specs create concurrently are newer than these (dated 2026-02) and fill the
    // unfiltered page 1, so scope the list to this spec's own orders before counting.
    await page.locator('#orders-search').fill(RUN);

    const rows = page.getByRole('row').filter({ hasText: customerName });
    await expect(rows).toHaveCount(4);

    // Newest first: SEPARATING (2026-02-20) row precedes AWAITING_PAYMENT (2026-02-01).
    const firstId = producingId.slice(0, 8);
    const lastId = awaitingId.slice(0, 8);
    const bodyText = await page.getByRole('table').textContent();
    expect(bodyText?.indexOf(firstId)).toBeLessThan(bodyText?.indexOf(lastId) ?? -1);

    // The order-code cell shows the full id, not an 8-char `…` truncation.
    const producingRow = page.getByRole('row').filter({ hasText: producingId.slice(0, 8) });
    await expect(producingRow).toContainText(producingId);
    await expect(producingRow).not.toContainText('…');

    // Filter by SEPARATING narrows to the single matching seeded order.
    await page.getByRole('combobox', { name: 'Filtrar por status' }).click();
    await page.getByRole('option', { name: 'Separando Pedido', exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: customerName })).toHaveCount(1);
    await expect(page.getByRole('row').filter({ hasText: producingId.slice(0, 8) })).toBeVisible();
  });

  test('opens an order and shows items, customer and time-sorted status history', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${producingId}`);
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: new RegExp(`Pedido #${producingId.slice(0, 8)}`, 'i') })).toBeVisible();
    await expect(page.getByText(customerName)).toBeVisible();

    // The header back control is icon-only: it exposes an accessible name but
    // renders no visible text label beside the arrow.
    const backControl = page.getByRole('button', { name: 'Pedidos' });
    await expect(backControl).toBeVisible();
    await expect(backControl).toHaveText('');

    // The single seeded item is listed by its product's name, linking to the product.
    await expect(page.getByRole('link', { name: `Óleo E2E ${RUN}` })).toHaveAttribute('href', `/admin/products/${productId}`);

    // History section lists the three entries in chronological order.
    const history = page.getByText('Histórico de Status').locator('..');
    await expect(history).toContainText('Aguardando Pagamento');
    await expect(history).toContainText('Pagamento Aprovado');
    await expect(history).toContainText('Separando Pedido');
    const histText = (await history.textContent()) ?? '';
    expect(histText.indexOf('Aguardando Pagamento')).toBeLessThan(histText.indexOf('Pagamento Aprovado'));
    expect(histText.indexOf('Pagamento Aprovado')).toBeLessThan(histText.indexOf('Separando Pedido'));
  });

  test('shows an itemised promotion breakdown that sums to the order discount', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${promoOrderId}`);
    await stillAnimations(page);

    const info = page.getByText('Informações').locator('..');

    // One line per OrderPromotion: name, coupon code (when present), rule, amount.
    await expect(info.getByText(new RegExp(`Boas-vindas ${RUN}.*BEMVINDO-${RUN}.*10%`))).toBeVisible();
    await expect(info.getByText(new RegExp(`Frete fixo ${RUN}`))).toBeVisible();
    await expect(info.getByText('−R$ 10,00')).toBeVisible();
    await expect(info.getByText('−R$ 5,00')).toBeVisible();

    // Discount total equals the sum of the promotion amounts, and feeds the order total.
    await expect(info.getByText('Desconto total')).toBeVisible();
    await expect(info.getByText('−R$ 15,00')).toBeVisible();
    await expect(info.getByText('R$ 105,00')).toBeVisible();

    // No lumped, unattributed "Desconto" line remains.
    await expect(info.getByText('Desconto', { exact: true })).toHaveCount(0);
  });

  test('shows no discount line for an order without promotions', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${producingId}`);
    await stillAnimations(page);

    const info = page.getByText('Informações').locator('..');
    await expect(info.getByText('Subtotal')).toBeVisible();
    await expect(info.getByText(/desconto/i)).toHaveCount(0);
  });

  test('advances a paid order through the fulfilment dropdown and records history', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${approvedId}`);
    await stillAnimations(page);

    await page.getByRole('combobox').click();
    // Only the fulfilment stages are offered — never AWAITING_PAYMENT / PAYMENT_APPROVED.
    await expect(page.getByRole('option', { name: /aguardando pagamento/i })).toHaveCount(0);
    await expect(page.getByRole('option', { name: /pagamento aprovado/i })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Separando Pedido' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Enviado' })).toHaveCount(0); // Cannot skip directly to shipped

    await page.getByRole('option', { name: 'Separando Pedido' }).click();
    await page.getByRole('button', { name: /atualizar/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/atualizar status do pedido/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${approvedId}`) && r.request().method() === 'PATCH' && r.status() === 200),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);

    await expect(page.getByText(/status atualizado com sucesso/i)).toBeVisible();

    const history = page.getByText('Histórico de Status').locator('..');
    await expect(history).toContainText('Separando Pedido');
  });

  test('blocks advancing an order that is still awaiting payment', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${awaitingId}`);
    await stillAnimations(page);

    // The status transition combobox should be hidden entirely for AWAITING_PAYMENT orders
    await expect(page.getByRole('combobox')).toHaveCount(0);
  });

  test('cancels an order with a mandatory reason and records history', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${producingId}`);
    await stillAnimations(page);

    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Cancelado' }).click();
    
    // The reason input should appear
    const reasonInput = page.getByPlaceholder('Motivo do cancelamento (obrigatório)');
    await expect(reasonInput).toBeVisible();

    // The update button should be disabled while reason is empty
    const updateButton = page.getByRole('button', { name: /atualizar/i });
    await expect(updateButton).toBeDisabled();

    // Fill the reason
    await reasonInput.fill('Falta de estoque de embalagem');
    await expect(updateButton).toBeEnabled();

    await updateButton.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/atualizar status do pedido/i);
    await expect(dialog).toContainText('Cancelado');
    
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${producingId}`) && r.request().method() === 'PATCH' && r.status() === 200),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);

    await expect(page.getByText(/status atualizado com sucesso/i)).toBeVisible();

    const history = page.getByText('Histórico de Status').locator('..');
    await expect(history).toContainText('Cancelado');
  });

  test('hides the recreate buttons for an order that is not eligible (AWAITING_PAYMENT)', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${awaitingId}`);
    await stillAnimations(page);

    await expect(page.getByRole('button', { name: 'Recriar pedido' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Recriar com endereço corrigido' })).toHaveCount(0);
  });

  test('recreates a cancelled order and navigates to the new order, already paid', async ({ page }) => {
    const cancelledId = await seedOrder({
      status: 'CANCELLED',
      createdAt: new Date('2026-02-20T10:00:00Z'),
      history: [
        { status: 'AWAITING_PAYMENT', at: new Date('2026-02-20T10:00:00Z') },
        { status: 'CANCELLED', at: new Date('2026-02-20T11:00:00Z') },
      ],
    });
    extraOrderIds.push(cancelledId);
    await db.orm.public.OrderShippingAddress.create({
      id: crypto.randomUUID(),
      orderId: cancelledId,
      recipientName: customerName,
      cep: '01310100',
      street: 'Av. Paulista',
      number: '100',
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    });

    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/orders/${cancelledId}`);
    await stillAnimations(page);

    await page.getByRole('button', { name: 'Recriar pedido' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/recriar este pedido/i);

    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes(`/api/admin/orders/${cancelledId}/recreate`) && r.request().method() === 'POST' && r.status() === 200,
      ),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    const newOrderId = (await response.json()).data.id as string;
    extraOrderIds.push(newOrderId);

    await expect(page.getByText(/pedido recriado com sucesso/i)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${newOrderId}$`));
    await expect(page.getByRole('heading', { name: new RegExp(`Pedido #${newOrderId.slice(0, 8)}`, 'i') })).toBeVisible();

    const parent = await db.orm.public.Order.where({ id: cancelledId }).first();
    expect(parent?.status).toBe('REPLACED');
    expect(parent?.replacedByOrderId).toBe(newOrderId);
  });
});
