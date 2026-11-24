import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';

// admin-mobile-shell-and-lists: the admin on a phone (390x844).
test.use({ viewport: { width: 390, height: 844 } });

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

const LIST_PATHS = [
  '/admin/orders',
  '/admin/products',
  '/admin/categories',
  '/admin/users',
  '/admin/nfe',
  '/admin/promotions',
  '/admin/batches',
  '/admin/packaging',
  '/admin/shipping',
  '/admin/tarefas',
];

let productId: string;
let customerId: string;
let customerName: string;
let orderId: string;

async function createAdmin(): Promise<string> {
  const email = `admin-mobile-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Mobile Admin',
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

async function stillAnimations(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

test.beforeAll(async () => {
  productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: `Óleo Mobile ${RUN}`,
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

  customerId = crypto.randomUUID();
  customerName = `Cliente Mobile ${RUN}`;
  await db.orm.public.User.create({
    id: customerId,
    email: `c-${customerId}@test.com`,
    name: customerName,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  orderId = crypto.randomUUID();
  const createdAt = new Date('2026-02-01T10:00:00Z');
  await db.orm.public.Order.create({
    id: orderId,
    userId: customerId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '20',
    discount: '0.00',
    total: '120.00',
    createdAt,
    updatedAt: createdAt,
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity: 2,
    price: '50',
  });
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId,
    status: 'AWAITING_PAYMENT',
    createdAt,
  });
});

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "OrderStatusHistory" WHERE "orderId" = '${orderId}';`);
  await executeRawUnsafe(`DELETE FROM "OrderItem" WHERE "orderId" = '${orderId}';`);
  await executeRawUnsafe(`DELETE FROM "Order" WHERE id = '${orderId}';`);
  await executeRawUnsafe(`DELETE FROM "Product" WHERE id = '${productId}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE id = '${customerId}';`);
});

test.describe('Admin on a phone (390x844)', () => {
  test('opens the drawer, goes to orders and opens an order through its card', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto('/admin');
    await stillAnimations(page);

    // The fixed desktop column is gone; the menu button replaces it.
    await expect(page.getByRole('navigation', { name: 'admin sidebar' })).toBeHidden();
    await expect(page.locator('footer')).toHaveCount(0);

    await page.getByRole('button', { name: 'Abrir menu' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Sair do painel administrativo' })).toBeInViewport();

    await drawer.getByRole('link', { name: 'Pedidos' }).click();
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const card = page.getByRole('link', { name: new RegExp(orderId) });
    await expect(card).toBeVisible();
    await expect(card).toContainText(customerName);
    await expect(page.getByRole('table')).toHaveCount(0);

    await card.click();
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${orderId}$`));
  });

  test('has no horizontal scroll on any list page', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);

    for (const path of LIST_PATHS) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await stillAnimations(page);
      // `main` scrolls on its own, so the document alone never shows a clipped list.
      const { page: pageOverflow, main, mainWidth } = await page.evaluate(() => {
        const mains = document.querySelectorAll('main');
        const inner = mains[mains.length - 1];
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          main: inner.scrollWidth - inner.clientWidth,
          mainWidth: inner.clientWidth,
        };
      });
      expect(pageOverflow, `${path}: page overflows by ${pageOverflow}px`).toBeLessThanOrEqual(0);
      expect(main, `${path}: content overflows by ${main}px`).toBeLessThanOrEqual(0);
      expect(mainWidth, `${path}: content is only ${mainWidth}px wide`).toBeGreaterThanOrEqual(380);
    }
  });
});
