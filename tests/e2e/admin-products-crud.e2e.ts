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
  const email = `admin-products-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Products Admin',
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

/** Fill the required "Envio e Fiscal" section of the product form. */
async function fillEnvioEFiscal(
  page: Page,
  over: Partial<Record<'peso' | 'altura' | 'largura' | 'comprimento' | 'ncm' | 'cfop' | 'origem' | 'unidade', string>> = {},
): Promise<void> {
  await page.getByLabel('Peso total da embalagem do produto (g) *').fill(over.peso ?? '150');
  await page.getByLabel('Altura (mm) *').fill(over.altura ?? '110');
  await page.getByLabel('Largura (mm) *').fill(over.largura ?? '60');
  await page.getByLabel('Comprimento (mm) *').fill(over.comprimento ?? '60');
  await page.getByLabel('NCM *').fill(over.ncm ?? '33030010');
  await page.getByLabel('CFOP *').fill(over.cfop ?? '5102');
  await page.getByRole('combobox', { name: /origem/i }).click();
  await page.getByRole('option', { name: new RegExp(`^${over.origem ?? '0'} -`) }).click();
  await page.getByLabel('Unidade comercial *').fill(over.unidade ?? 'UN');
}

/** Fill the ten mandatory descriptive fields (design D1, `product-content-completeness`). */
async function fillMandatoryDescriptive(page: Page): Promise<void> {
  await page.getByLabel(/Composição \(PT\)/).fill('Óleo essencial de lavanda, óleo de coco fracionado.');
  await page.getByLabel(/^Volume/).fill('30ml');
  await page.getByLabel(/Peso líquido/).fill('28g');
  await page.getByLabel(/Modo de uso/).fill('Aplique algumas gotas nos pulsos antes de dormir.');
  await page.getByLabel(/Nome da nota/).first().fill('Lavanda');
  await page.getByLabel(/Descrição da nota/).first().fill('Calmante e relaxante.');
  await page.getByLabel(/Ritual — antes/i).fill('Antes de aplicar,');
  await page.getByLabel(/Ritual — frase/i).fill('respire fundo.');
  await page.getByLabel(/Ritual — complemento/i).fill('Que seja.');
  await page.getByLabel(/Precauções/).fill('Evite contato com os olhos.');
  await page.getByLabel(/Composição \(INCI\)/).fill('Lavandula angustifolia oil');
}

async function stillAnimations(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

/** Seed a product row directly. Returns its id. */
async function seedProduct(name: string, category = 'Óleo'): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name,
    categoryId: await testCategoryId(category),
    description: 'Descrição de teste',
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
    price: '0',
    stock: 0,
    updatedAt: new Date(),
  });
  return id;
}

/** Seed `n` products named `<prefix> NN`, oldest first. */
async function seedProducts(n: number, prefix: string): Promise<void> {
  const base = Date.now();
  for (let i = 0; i < n; i++) {
    const id = crypto.randomUUID();
    await db.orm.public.Product.create({
      id,
      slug: `slug-${id}`,
      name: `${prefix} ${String(i + 1).padStart(2, '0')}`,
      categoryId: await testCategoryId('Óleo'),
      description: 'Descrição de teste',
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
      price: '0',
      stock: 0,
      createdAt: new Date(base - (n - i) * 1000),
      updatedAt: new Date(),
    });
  }
}

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "Product" WHERE name LIKE '%${RUN}%';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-products-e2e-${RUN}-%';`);
  // Leave the shared `db` / `prisma` singletons open for other specs on this worker.
});

test.describe('Admin Products CRUD', () => {
  test('lists products with a working table', async ({ page }) => {
    const name = `Produto Lista ${RUN}`;
    await seedProduct(name);
    await signIn(page, await createAdmin());
    await page.goto('/admin/products');
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: /produtos/i })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /tarot card/i })).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  });

  test('creates a product through the form and confirmation dialog', async ({ page }) => {
    const name = `Produto Novo ${RUN}`;
    // The Categoria select lists live active categories — make sure "Óleo" is one.
    await testCategoryId('Óleo');
    await signIn(page, await createAdmin());
    await page.goto('/admin/products');
    await stillAnimations(page);

    await page.getByRole('button', { name: /novo produto/i }).click();
    await expect(page).toHaveURL(/\/admin\/products\/new/);
    await expect(page.getByRole('heading', { name: /novo produto/i })).toBeVisible();

    await page.getByLabel(/nome \*/i).fill(name);
    await page.getByLabel('Descrição *').fill('Descrição do produto de teste');

    // Categoria is a Select, not a text field.
    await page.getByRole('combobox', { name: /categoria/i }).click();
    await page.getByRole('option', { name: 'Óleo', exact: true }).click();

    // Envio e Fiscal — required for every new product.
    await fillEnvioEFiscal(page);
    // The nine descriptive fields — also required for every new product.
    await fillMandatoryDescriptive(page);

    await page.getByRole('button', { name: /salvar produto/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/criar produto/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/admin/products') && r.request().method() === 'POST' && r.status() === 201),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);

    await expect(page.getByText(/produto criado com sucesso/i)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/products$/);
    await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  });

  test('updates a product and shows a success toast', async ({ page }) => {
    const name = `Produto Editar ${RUN}`;
    const updated = `Produto Editado ${RUN}`;
    const id = await seedProduct(name);
    await signIn(page, await createAdmin());
    await page.goto(`/admin/products/${id}`);
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: new RegExp(`Editar: ${name}`, 'i') })).toBeVisible();

    await page.getByLabel(/nome \*/i).fill(updated);
    // Fill the Envio e Fiscal section (the seeded row has them null).
    await fillEnvioEFiscal(page, { peso: '175', ncm: '33049900', unidade: 'CX' });
    await page.getByRole('button', { name: /salvar alterações/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/salvar alterações/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/products/${id}`) && r.request().method() === 'PATCH' && r.status() === 200),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);

    await expect(page.getByText(/produto atualizado com sucesso/i)).toBeVisible();

    // Round-trips: reload the edit page and the section shows the saved values.
    await page.goto(`/admin/products/${id}`);
    await stillAnimations(page);
    await expect(page.getByLabel('Peso total da embalagem do produto (g) *')).toHaveValue('175');
    await expect(page.getByLabel('NCM *')).toHaveValue('33049900');
    await expect(page.getByLabel('Unidade comercial *')).toHaveValue('CX');
  });

  test('filters the list by the q search box (name or category)', async ({ page }) => {
    const needle = `Filtravel-${RUN}`;
    const other = `Invisivel-${RUN}`;
    await seedProduct(needle);
    await seedProduct(other);
    await signIn(page, await createAdmin());
    await page.goto('/admin/products');
    await stillAnimations(page);

    await expect(page.getByRole('row').filter({ hasText: needle })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: other })).toBeVisible();

    await page.locator('#products-search').fill(needle);

    await expect(page.getByRole('row').filter({ hasText: needle })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: other })).toHaveCount(0);
  });

  test('pages through results with the shared pagination controls', async ({ page }) => {
    const prefix = `Paginado ${RUN}`;
    await seedProducts(11, prefix);
    await signIn(page, await createAdmin());
    await page.goto('/admin/products');
    await stillAnimations(page);

    // Isolate this run's 11 rows.
    await page.locator('#products-search').fill(prefix);
    await expect(page.getByText(/11 produtos encontrados/i)).toBeVisible();

    // Page size 10 -> 2 pages.
    await page.getByLabel('Itens por página').click();
    await page.getByRole('option', { name: '10', exact: true }).click();
    await expect(page.getByText('1 / 2')).toBeVisible();

    // Newest first: "11" on page 1, "01" only on page 2.
    await expect(page.getByRole('row').filter({ hasText: `${prefix} 11` })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: `${prefix} 01` })).toHaveCount(0);

    await page.getByRole('button', { name: /próxima/i }).click();
    await expect(page.getByText('2 / 2')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: `${prefix} 01` })).toBeVisible();

    // Jump straight back to page 1.
    await page.getByLabel('Ir para a página').fill('1');
    await page.getByRole('button', { name: /^ir$/i }).click();
    await expect(page.getByText('1 / 2')).toBeVisible();

    // Bump the page size so everything fits on one page.
    await page.getByLabel('Itens por página').click();
    await page.getByRole('option', { name: '50', exact: true }).click();
    await expect(page.getByText('1 / 1')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: `${prefix} 01` })).toBeVisible();
  });

  test('deletes a product after confirming in the dialog', async ({ page }) => {
    const name = `Produto Excluir ${RUN}`;
    const id = await seedProduct(name);
    await signIn(page, await createAdmin());
    await page.goto('/admin/products');
    await stillAnimations(page);

    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: /excluir/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(name);
    await expect(dialog).toContainText(/esta ação não poderá ser desfeita/i);

    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/products/${id}`) && r.request().method() === 'DELETE' && r.status() === 200),
      dialog.getByRole('button', { name: /^excluir$/i }).click(),
    ]);

    await expect(page.getByText(/excluído com sucesso/i)).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
  });
});
