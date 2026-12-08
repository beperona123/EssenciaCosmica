import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-promos-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Promos Admin',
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

async function seedProduct(name: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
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
    price: '80',
    stock: 100,
    updatedAt: new Date(),
  });
  return id;
}

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "Promotion" WHERE name LIKE '%${RUN}';`);
  await executeRawUnsafe(`DELETE FROM "Product" WHERE name LIKE '%${RUN}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-promos-e2e-${RUN}-%';`);
  // Leave the shared `db` / `prisma` singletons open for other specs on this worker.
});

test.describe('Admin Promotions', () => {
  test('creates a "buy 3 of product X, 15% off, 1 per customer, non-stackable" coupon and lists it with its rules', async ({ page }) => {
    const productName = `Óleo Alvo ${RUN}`;
    await seedProduct(productName);
    const promoName = `Compre 3 e ganhe 15% ${RUN}`;
    const code = `COMPRE3${RUN.toUpperCase()}`;

    await signIn(page, await createAdmin());
    await page.goto('/admin/promotions');
    await stillAnimations(page);

    await page.locator('#admin-header-action').click();
    await expect(page).toHaveURL(/\/admin\/promotions\/new/);

    await page.getByLabel('Nome *').fill(promoName);
    // Aplicação defaults to "Código de cupom" — the code field is shown.
    await page.getByLabel('Código *').fill(code);
    await page.getByLabel(/valor \*/i).fill('15');

    // Target a specific product; its Select only appears after choosing the radio.
    await page.getByLabel('Produto específico').check();
    await page.locator('button[role="combobox"]').filter({ hasText: /selecione/i }).click();
    await page.getByRole('option', { name: productName, exact: true }).click();

    await page.getByLabel('Quantidade mínima').fill('3');
    await page.getByLabel('Limite por cliente').fill('1');
    await page.getByLabel('Não (exclusiva)').check();

    await page.getByRole('button', { name: /salvar promoção/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/criar promoção/i);
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/admin/promotions') &&
          r.request().method() === 'POST' &&
          r.status() === 201,
      ),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);

    await expect(page.getByText(/promoção criada com sucesso/i)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/promotions$/);

    const row = page.getByRole('row').filter({ hasText: promoName });
    await expect(row).toBeVisible();
    await expect(row).toContainText(code);
    await expect(row).toContainText('15%');
    // The "Regras" column surfaces stacking + usage limits per row.
    await expect(row).toContainText('Exclusiva');
    await expect(row).toContainText('1 por cliente');

    // And it round-trips into the edit form.
    await row.getByRole('button', { name: /editar/i }).click();
    await expect(page).toHaveURL(/\/admin\/promotions\/[0-9a-f-]+$/);
    await expect(page.getByLabel('Limite por cliente').filter({ visible: true })).toHaveValue('1');
    await expect(page.getByLabel('Quantidade mínima').filter({ visible: true })).toHaveValue('3');
    await expect(page.getByLabel('Não (exclusiva)').filter({ visible: true })).toBeChecked();
  });

  test('creates an automatic (couponless) promotion applied to the whole cart', async ({ page }) => {
    const promoName = `10% no carrinho ${RUN}`;

    await signIn(page, await createAdmin());
    await page.goto('/admin/promotions/new');
    await stillAnimations(page);

    await page.getByLabel('Nome *').fill(promoName);
    await page.getByLabel('Automática').check();
    // No code field for an automatic promotion, and the cart-total target is
    // the default — nothing else to select.
    await expect(page.getByLabel('Código *')).toHaveCount(0);
    await page.getByLabel(/valor \*/i).fill('10');

    await page.getByRole('button', { name: /salvar promoção/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/criar promoção/i);
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/admin/promotions') &&
          r.request().method() === 'POST' &&
          r.status() === 201,
      ),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);

    await expect(page.getByText(/promoção criada com sucesso/i)).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: promoName });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Automática');
    await expect(row).toContainText('10%');
    await expect(row).toContainText('Carrinho');
  });

  test('toggles a promotion active/inactive from the list', async ({ page }) => {
    const promoName = `Toggle Coupon ${RUN}`;
    const code = `TOGGLE${RUN.toUpperCase()}`;
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: promoName,
      code,
      isAutomatic: false,
      discountType: 'PERCENTAGE',
      value: '5',
      targetType: 'CART_TOTAL',
      stackable: true,
      isActive: true,
      updatedAt: new Date(),
    });

    await signIn(page, await createAdmin());
    await page.goto('/admin/promotions');
    await stillAnimations(page);

    const row = page.getByRole('row').filter({ hasText: promoName });
    await expect(row).toBeVisible();
    await expect(row.getByText('Ativa', { exact: true })).toBeVisible();

    // Toggling opens a confirmation dialog; the PATCH only fires on confirm.
    await row.getByRole('button', { name: /desativar/i }).click();
    const deactivateDialog = page.getByRole('dialog');
    await expect(deactivateDialog).toContainText(/desativar promoção/i);
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/admin/promotions/') && r.request().method() === 'PATCH' && r.status() === 200,
      ),
      deactivateDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/promoção desativada/i)).toBeVisible();
    await expect(row.getByText('Inativa', { exact: true })).toBeVisible();

    await row.getByRole('button', { name: /ativar/i }).click();
    const activateDialog = page.getByRole('dialog');
    await expect(activateDialog).toContainText(/ativar promoção/i);
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/admin/promotions/') && r.request().method() === 'PATCH' && r.status() === 200,
      ),
      activateDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/promoção ativada/i)).toBeVisible();
    await expect(row.getByText('Ativa', { exact: true })).toBeVisible();
  });
});
