import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';
import { expectHydrated } from './hydration';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-packaging-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Packaging Admin',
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
  await executeRawUnsafe(
    `DELETE FROM "PackagingOptionProduct" WHERE "productId" IN (SELECT id FROM "Product" WHERE name LIKE '%${RUN}');`,
  );
  await executeRawUnsafe(`DELETE FROM "PackagingOption" WHERE name LIKE '%${RUN}';`);
  await executeRawUnsafe(`DELETE FROM "Product" WHERE name LIKE '%${RUN}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-packaging-e2e-${RUN}-%';`);
});

test.describe('Admin Packaging', () => {
  test('creates a box, adds a deny override for a product, and deactivates the box', async ({ page }) => {
    const boxName = `Caixa E2E ${RUN}`;
    const productName = `Óleo Embalagem ${RUN}`;
    await seedProduct(productName);
    // The last active box can't be deactivated (LAST_ACTIVE_PACKAGING), and a
    // fresh e2e database has no other: keep a second active box around so this
    // spec's box is deactivatable. Named with RUN, so afterAll removes it.
    await db.orm.public.PackagingOption.create({
      id: crypto.randomUUID(),
      name: `Caixa Reserva E2E ${RUN}`,
      innerHeightMm: 160,
      innerWidthMm: 160,
      innerLengthMm: 250,
      maxWeightGrams: 5000,
      emptyWeightGrams: 80,
      isActive: true,
      sortOrder: 99,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await signIn(page, await createAdmin());
    await page.goto('/admin/packaging');
    await stillAnimations(page);

    // Create the box.
    const headerAction = page.locator('#admin-header-action');
    await expectHydrated(headerAction);
    await headerAction.click();
    await expect(page).toHaveURL(/\/admin\/packaging\/new/);

    const nameInput = page.getByLabel('Nome *');
    await expectHydrated(nameInput);
    const fillControlled = async (locator: ReturnType<Page['getByLabel']>, value: string) => {
      await expect(async () => {
        await locator.click();
        await locator.fill('');
        await locator.pressSequentially(value);
        // Assert the React-rendered `value` attribute (not just DOM `.value`) so we know
        // React 19 + react-hook-form's onChange committed the value before moving on.
        await expect(locator).toHaveAttribute('value', value);
      }).toPass();
    };
    await fillControlled(nameInput, boxName);
    await fillControlled(page.getByLabel('Altura *'), '100');
    await fillControlled(page.getByLabel('Largura *'), '150');
    await fillControlled(page.getByLabel('Comprimento *'), '200');
    await fillControlled(page.getByLabel('Peso máximo (caixa + itens) *'), '5000');

    await page.getByRole('button', { name: /salvar embalagem/i }).click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toContainText(/criar embalagem/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/admin/packaging') && r.request().method() === 'POST' && r.status() === 201),
      createDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/embalagem criada com sucesso/i)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/packaging$/);

    const row = page.getByRole('row').filter({ hasText: boxName });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Ativa');

    // Add a deny override for the product.
    await row.getByRole('button', { name: /editar/i }).click();
    await expect(page).toHaveURL(/\/admin\/packaging\/[0-9a-f-]+$/);

    await page.getByRole('button', { name: /adicionar exceção/i }).click();
    await page.locator('button[role="combobox"]').filter({ hasText: /selecione/i }).click();
    await page.getByRole('option', { name: productName, exact: true }).click();
    // "Permite (fits)" defaults to checked — uncheck it for a deny override.
    await page.getByLabel('Permite (fits)').click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/overrides') && r.request().method() === 'POST' && r.status() === 201),
      page.getByRole('button', { name: /^salvar$/i }).click(),
    ]);
    await expect(page.getByText(/exceção adicionada com sucesso/i)).toBeVisible();
    await expect(page.getByText(productName)).toBeVisible();
    await expect(page.getByText(/nunca cabe/i)).toBeVisible();

    // Deactivate the box from the list.
    await page.goto('/admin/packaging');
    const listRow = page.getByRole('row').filter({ hasText: boxName });
    await listRow.getByRole('button', { name: /desativar/i }).click();
    const deactivateDialog = page.getByRole('dialog');
    await expect(deactivateDialog).toContainText(/desativar embalagem/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/packaging/') && r.request().method() === 'PATCH' && r.status() === 200),
      deactivateDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/embalagem desativada com sucesso/i)).toBeVisible();
    await expect(listRow).toContainText('Inativa');
  });
});
