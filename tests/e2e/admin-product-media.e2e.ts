import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';
import { gotoUntilConverged } from './cache-convergence';

/**
 * `admin-product-media`: add / reorder / delete a product's media from the
 * product detail page (`/admin/products/[id]`), and upload an image file
 * (`product-media-cdn`). The test tier runs with `MOCK_S3`, so the upload checks
 * the stored URL and the rendered `src`, not the bytes (design D3).
 */

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-media-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Media Admin',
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

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: `Produto Mídia ${RUN} ${id.slice(0, 6)}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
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

async function seedActiveBatch(productId: string): Promise<void> {
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    preSalePrice: null,
    regularPrice: '79.90',
    status: 'ACTIVE',
  });
}

async function seedMedia(
  productId: string,
  url: string,
  displayOrder: number,
  mediaType: 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO' = 'CATALOG_PHOTO',
): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.ProductMedia.create({ id, productId, url, mediaType, displayOrder });
  return id;
}

/**
 * A row is the <li> wrapping one media entry. Match on the preview <img src>,
 * which is stable whether or not the row is in edit mode (the URL <p> is
 * swapped for an <input> while editing).
 */
function mediaRow(page: Page, url: string) {
  return page.getByRole('listitem').filter({ has: page.locator(`img[src="${url}"]`) });
}

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "Batch" WHERE "productId" IN (SELECT id FROM "Product" WHERE name LIKE '%${RUN}%');`);
  await executeRawUnsafe(`DELETE FROM "Product" WHERE name LIKE '%${RUN}%';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-media-e2e-${RUN}-%';`);
});

test.describe('Admin Product Media', () => {
  test('adds a media entry through the inline form', async ({ page }) => {
    const productId = await seedProduct();
    const url = `https://cdn.example.com/${RUN}-added.png`;
    await signIn(page, await createAdmin());
    await page.goto(`/admin/products/${productId}`);
    await stillAnimations(page);

    // Scope to the page heading — the sidebar nav also has a "Mídias do Produto" link.
    await expect(page.getByRole('main').getByText('Mídias do Produto')).toBeVisible();
    await page.getByRole('button', { name: /adicionar mídia/i }).click();

    await page.getByLabel('URL da mídia').fill(url);
    await page.getByLabel('Ordem da nova mídia').fill('1');

    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/admin/products/${productId}/media`) &&
          r.request().method() === 'POST' &&
          r.status() === 201,
      ),
      page.getByRole('button', { name: /^salvar$/i }).click(),
    ]);

    await expect(page.getByText(/mídia adicionada com sucesso/i)).toBeVisible();
    await expect(mediaRow(page, url)).toBeVisible();
  });

  test('reorders entries by editing displayOrder', async ({ page }) => {
    const productId = await seedProduct();
    const alpha = `https://cdn.example.com/${RUN}-alpha.png`;
    const beta = `https://cdn.example.com/${RUN}-beta.png`;
    await seedMedia(productId, alpha, 1);
    await seedMedia(productId, beta, 2);
    await signIn(page, await createAdmin());
    await page.goto(`/admin/products/${productId}`);
    await stillAnimations(page);

    // Initial order: alpha (1) before beta (2). Scope to media rows (rows with a
    // preview image) so admin-sidebar list items can't leak in.
    const urls = page
      .getByRole('listitem')
      .filter({ has: page.locator('img[alt*="Pré-visualização da mídia"]') })
      .locator('p.truncate');
    await expect(urls).toHaveText([alpha, beta]);

    // Push alpha behind beta by bumping its order to 5.
    await mediaRow(page, alpha).getByRole('button', { name: /editar mídia/i }).click();
    await mediaRow(page, alpha).getByLabel('Ordem').fill('5');
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/admin/products/${productId}/media/`) &&
          r.request().method() === 'PATCH' &&
          r.status() === 200,
      ),
      mediaRow(page, alpha).getByRole('button', { name: /salvar edição/i }).click(),
    ]);

    await expect(page.getByText(/mídia atualizada/i)).toBeVisible();
    await expect(urls).toHaveText([beta, alpha]);
  });

  test('deletes a media entry after confirming', async ({ page }) => {
    const productId = await seedProduct();
    const url = `https://cdn.example.com/${RUN}-remove.png`;
    const keep = `https://cdn.example.com/${RUN}-keep.png`;
    await seedMedia(productId, url, 1);
    await seedMedia(productId, keep, 2);
    await signIn(page, await createAdmin());
    await page.goto(`/admin/products/${productId}`);
    await stillAnimations(page);

    await mediaRow(page, url).getByRole('button', { name: /excluir mídia/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/excluir mídia\?/i);
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/admin/products/${productId}/media/`) &&
          r.request().method() === 'DELETE' &&
          r.status() === 200,
      ),
      dialog.getByRole('button', { name: /^excluir$/i }).click(),
    ]);

    await expect(page.getByText(/mídia excluída/i)).toBeVisible();
    await expect(mediaRow(page, url)).toHaveCount(0);
    await expect(mediaRow(page, keep)).toBeVisible();
  });

  test('uploads a JPEG, and the product page shows it from its /media/... URL', async ({ page }) => {
    const productId = await seedProduct();
    await seedActiveBatch(productId);
    // A JPEG signature plus run-unique bytes, so the content hash is new each run.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from(`JFIF ${RUN}`)]);
    const url = `/media/${crypto.createHash('sha256').update(jpeg).digest('hex')}.jpg`;
    await signIn(page, await createAdmin());
    await page.goto(`/admin/products/${productId}`);
    await stillAnimations(page);

    await page.getByRole('button', { name: /adicionar mídia/i }).click();
    await page.getByLabel('Arquivo da mídia').setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(page.getByText('foto.jpg')).toBeVisible();
    await expect(page.getByLabel('URL da mídia')).toBeDisabled();

    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes(`/api/admin/products/${productId}/media/upload`) && r.status() === 201,
      ),
      page.getByRole('button', { name: /^salvar$/i }).click(),
    ]);
    await expect(page.getByText(/mídia adicionada com sucesso/i)).toBeVisible();
    await expect(mediaRow(page, url)).toBeVisible();

    const rows = await db.orm.public.ProductMedia.where({ productId }).all();
    expect(rows.map((r) => r.url)).toEqual([url]);

    await gotoUntilConverged(page, `/produtos/${productId}`, (opts) =>
      expect(page.locator(`img[src="${url}"]`).first()).toBeAttached(opts),
    );
  });

  test('refuses an SVG in the browser and a disguised file on the server', async ({ page }) => {
    const productId = await seedProduct();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await signIn(page, await createAdmin());
    await page.goto(`/admin/products/${productId}`);
    await stillAnimations(page);
    await page.getByRole('button', { name: /adicionar mídia/i }).click();

    await page.getByLabel('Arquivo da mídia').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: svg });
    await expect(page.getByText(/envie uma imagem JPEG, PNG, WebP ou GIF/i)).toBeVisible();
    await expect(page.getByLabel('URL da mídia')).toBeEnabled();

    // An SVG renamed to .png passes the browser's type check; the server reads the content.
    await page.getByLabel('Arquivo da mídia').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: svg });
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes(`/api/admin/products/${productId}/media/upload`) && r.status() === 400,
      ),
      page.getByRole('button', { name: /^salvar$/i }).click(),
    ]);
    await expect(page.getByText(/envie uma imagem JPEG, PNG, WebP ou GIF/i).first()).toBeVisible();
    expect(await db.orm.public.ProductMedia.where({ productId }).all()).toEqual([]);
  });
});

