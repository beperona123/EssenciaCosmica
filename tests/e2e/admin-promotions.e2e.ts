import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { prisma } from '../../src/lib/prisma';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-promos-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await prisma.user.create({
    data: {
      id: crypto.randomUUID(),
      email,
      name: 'E2E Promos Admin',
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      phone: '11999999999',
      cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
      role: 'ADMIN',
      updatedAt: new Date(),
    },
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

async function seedProduct(name: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    name,
    category: 'Óleo',
    tarotCard: 'A Estrela',
    description: 'Item de teste',
    price: '80',
    stock: 100,
    updatedAt: new Date(),
  });
  return id;
}

test.afterAll(async () => {
  await prisma.$executeRawUnsafe(`DELETE FROM "Promotion" WHERE name LIKE '%${RUN}';`);
  await prisma.$executeRawUnsafe(`DELETE FROM "Product" WHERE name LIKE '%${RUN}';`);
  await prisma.$executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-promos-e2e-${RUN}-%';`);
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
    await expect(page.getByLabel('Limite por cliente')).toHaveValue('1');
    await expect(page.getByLabel('Quantidade mínima')).toHaveValue('3');
    await expect(page.getByLabel('Não (exclusiva)')).toBeChecked();
  });
});
