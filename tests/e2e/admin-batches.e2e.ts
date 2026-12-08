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
  const email = `admin-batches-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Batches Admin',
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
    ncm: '33029019',
    cfop: '5102',
    originCode: 0,
    updatedAt: new Date(),
  });
  // product-media-required-to-sell: publishing needs complete media.
  const rows: Array<[string, number]> = [['CATALOG_PHOTO', 0], ['CATALOG_GIF', 0], ...Array.from({ length: 6 }, (_, i): [string, number] => ['CAROUSEL_PHOTO', i])];
  for (const [mediaType, displayOrder] of rows) {
    await db.orm.public.ProductMedia.create({
      id: crypto.randomUUID(),
      productId: id,
      url: `https://cdn.example.test/${id}/${mediaType}-${displayOrder}.jpg`,
      mediaType: mediaType as 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO',
      displayOrder,
    });
  }
  return id;
}

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "Batch" WHERE "productId" IN (SELECT id FROM "Product" WHERE name LIKE '%${RUN}');`);
  await executeRawUnsafe(`DELETE FROM "ProductMedia" WHERE "productId" IN (SELECT id FROM "Product" WHERE name LIKE '%${RUN}');`);
  await executeRawUnsafe(`DELETE FROM "Product" WHERE name LIKE '%${RUN}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-batches-e2e-${RUN}-%';`);
});

test.describe('Admin Batches', () => {
  test('creates a batch and advances it through the full lifecycle to Esgotado', async ({ page }) => {
    const productName = `Óleo Lote ${RUN}`;
    await seedProduct(productName);

    await signIn(page, await createAdmin());
    await page.goto('/admin/batches');
    await stillAnimations(page);

    const headerAction = page.locator('#admin-header-action');
    await expectHydrated(headerAction);
    await headerAction.click();
    await expect(page).toHaveURL(/\/admin\/batches\/new/);

    await page.locator('button[role="combobox"]').filter({ hasText: /selecione/i }).click();
    await page.getByRole('option', { name: productName, exact: true }).click();
    await page.getByLabel('Quantidade Total *').fill('10');
    await page.getByLabel('Quantidade Disponível *').fill('10');
    await page.getByLabel('Preço Regular (R$) *').fill('80');

    await page.getByRole('button', { name: /salvar lote/i }).click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toContainText(/criar lote/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/admin/batches') && r.request().method() === 'POST' && r.status() === 201),
      createDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/lote criado com sucesso/i)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/batches$/);

    const row = page.getByRole('row').filter({ hasText: productName });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Rascunho');

    const editar = row.getByRole('button', { name: /editar/i });
    await expectHydrated(editar);
    await editar.click();
    await expect(page).toHaveURL(/\/admin\/batches\/[0-9a-f-]+$/);

    // DRAFT -> PRE_SALE -> ACTIVE -> SOLD_OUT, one publish click per step.
    const steps: { current: RegExp; publishLabel: RegExp; next: string }[] = [
      { current: /rascunho/i, publishLabel: /publicar lote/i, next: 'Pré-venda' },
      { current: /pré-venda/i, publishLabel: /colocar à venda/i, next: 'Ativo' },
      { current: /ativo/i, publishLabel: /marcar como esgotado/i, next: 'Esgotado' },
    ];

    for (const step of steps) {
      await expect(page.getByText(step.current).first()).toBeVisible();
      await page.getByRole('button', { name: step.publishLabel }).click();
      const publishDialog = page.getByRole('dialog');
      await expect(publishDialog).toBeVisible();
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/admin/batches/') && r.request().method() === 'PATCH' && r.status() === 200),
        publishDialog.getByRole('button', { name: /confirmar/i }).click(),
      ]);
      await expect(page.getByText(/status do lote atualizado/i).first()).toBeVisible();
      await expect(page.getByText(step.next, { exact: true }).first()).toBeVisible();
    }

    // Fully esgotado: no further publish action is offered.
    await expect(page.getByRole('button', { name: /publicar|colocar à venda|marcar como esgotado/i })).toHaveCount(0);
  });
});
