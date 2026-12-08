import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { invalidateCatalogServerFree } from '../../src/lib/cache/catalogCache';
import { testCategoryId } from './category-fixture';
import { gotoUntilConverged } from './cache-convergence';
import {
  registerCustomer,
  seedAddress,
  seedShippingRule,
  placeOrder,
} from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function createAdmin(): Promise<string> {
  const email = `admin-cache-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Cache Admin',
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

async function seedTestProduct(name: string, over: {
  stock?: number;
  regularPrice?: string;
  preSalePrice?: string | null;
  status?: 'ACTIVE' | 'PRE_SALE';
  launchDate?: Date | null;
} = {}): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  const categoryId = await testCategoryId('Óleo');
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name,
    categoryId,
    tarotCard: 'A Estrela',
    description: 'Item de teste de cache',
    ingredients: 'Óleos essenciais',
    volume: '10ml',
    netWeight: '9g',
    ritualGuidance: 'Aplique suavemente.',
    aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante' }],
    ritualPrePhrase: 'Antes de aplicar,',
    ritualPhrase: 'respire fundo.',
    ritualComplementaryText: 'Que seja.',
    precautions: 'Uso externo.',
    compositionInci: 'Lavandula oil',
    price: 0,
    stock: over.stock ?? 10,
    updatedAt: new Date(),
  });

  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: over.stock ?? 10,
    availableQuantity: over.stock ?? 10,
    preSalePrice: over.preSalePrice ?? null,
    regularPrice: over.regularPrice ?? '100.00',
    status: over.status ?? 'ACTIVE',
    launchDate: over.launchDate ?? null,
  });

  await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url: 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=600&q=80',
    mediaType: 'CATALOG_PHOTO',
    displayOrder: 1,
  });

  await invalidateCatalogServerFree(productId);
  return { productId, batchId };
}

test.afterAll(async () => {
  const rows = await db.orm.public.Product.where((p) => p.name.ilike(`%${RUN}%`)).all();
  for (const p of rows) {
    const media = await db.orm.public.ProductMedia.where({ productId: p.id }).all();
    await Promise.all(media.map((m) => db.orm.public.ProductMedia.where({ id: m.id }).delete().catch(() => {})));
    const batches = await db.orm.public.Batch.where({ productId: p.id }).all();
    await Promise.all(batches.map((b) => db.orm.public.Batch.where({ id: b.id }).delete().catch(() => {})));
    await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  }
  const adminUsers = await db.orm.public.User.where((u) => u.email.ilike(`%admin-cache-e2e-${RUN}%`)).all();
  for (const u of adminUsers) {
    await db.orm.public.User.where({ id: u.id }).delete().catch(() => {});
  }
  await invalidateCatalogServerFree();
});

test.describe('Catalog Data Cache & Freshness', () => {
  test.describe.configure({ mode: 'serial' });

  test('a purchase lowers the "Restam N" another visitor sees', async ({ page, browser }) => {
    const productName = `Óleo Estoque ${RUN}`;
    const { productId } = await seedTestProduct(productName, { stock: 5 });

    // Buyer registers and purchases 1 unit
    const buyerEmail = `buyer-cache-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const { userId } = await registerCustomer(page, buyerEmail, `Comprador ${RUN}`);
    const addressId = await seedAddress(userId);
    await seedShippingRule();
    await placeOrder(page, addressId, productId, 1);

    // Another visitor in a fresh context opens the product
    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();

    // The order and the seed are out-of-process writes: cross the cache refresh throttle.
    await gotoUntilConverged(visitorPage, `/produtos/${productId}`, async (opts) => {
      await expect(visitorPage.locator('main').getByText(productName).last()).toBeVisible(opts);
      await expect(visitorPage.getByText('Restam 4 unidades').last()).toBeVisible(opts);
    });

    await visitorContext.close();
  });

  test('an admin price edit shows on listing and detail', async ({ page, browser }) => {
    const productName = `Óleo Preço ${RUN}`;
    const { productId, batchId } = await seedTestProduct(productName, { regularPrice: '100.00' });

    // Warm up the cache for visitor
    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();
    // The seed is an out-of-process write: a single visit can still see the pre-seed listing.
    const card = visitorPage.locator('div.group').filter({ hasText: productName }).first();
    await gotoUntilConverged(visitorPage, '/produtos', async (opts) => {
      await expect(card).toBeVisible(opts);
      await expect(card.getByText('R$ 100,00').first()).toBeVisible(opts);
    });

    // Admin edits price to 150.00
    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    const updateRes = await page.request.patch(`/api/admin/batches/${batchId}`, {
      data: { regularPrice: 150 },
    });
    expect(updateRes.status()).toBe(200);

    // Visitor reloads /produtos and /produtos/[id]
    await gotoUntilConverged(visitorPage, '/produtos', async (opts) => {
      await expect(card).toBeVisible(opts);
      await expect(card.getByText('R$ 150,00').first()).toBeVisible(opts);
    });

    await gotoUntilConverged(visitorPage, `/produtos/${productId}`, async (opts) => {
      await expect(visitorPage.locator('main').getByText(productName).last()).toBeVisible(opts);
      await expect(visitorPage.getByText('R$ 150,00').last()).toBeVisible(opts);
    });

    await visitorContext.close();
  });

  test('a scheduled launch (cron route called with CRON_SECRET) turns pre-sale into available', async ({ page, browser }) => {
    const productName = `Óleo Sweep ${RUN}`;
    const pastLaunchDate = new Date(Date.now() - 60_000);
    const { productId } = await seedTestProduct(productName, {
      status: 'PRE_SALE',
      preSalePrice: '80.00',
      regularPrice: '120.00',
      launchDate: pastLaunchDate,
    });

    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();

    // Warm cache: visitor sees pre-sale
    await gotoUntilConverged(visitorPage, `/produtos/${productId}`, async (opts) => {
      await expect(visitorPage.locator('main').getByText(productName).last()).toBeVisible(opts);
      await expect(visitorPage.getByText('Pré-venda').last()).toBeVisible(opts);
      await expect(visitorPage.getByText('R$ 80,00').last()).toBeVisible(opts);
    });

    // Trigger cron sweep with CRON_SECRET
    const cronSecret = process.env.CRON_SECRET || 'dev-cron-secret';
    const cronRes = await page.request.get('/api/cron/batch-launch-sweep', {
      headers: { authorization: `Bearer ${cronSecret}` },
    });
    expect(cronRes.status()).toBe(200);
    const cronData = await cronRes.json();
    expect(cronData.data.advanced).toBeGreaterThanOrEqual(1);

    // Visitor reloads: now regular price and no pre-sale badge
    await gotoUntilConverged(visitorPage, `/produtos/${productId}`, async (opts) => {
      await expect(visitorPage.locator('main').getByText(productName).last()).toBeVisible(opts);
      await expect(visitorPage.getByText('Pré-venda')).toHaveCount(0, opts);
      await expect(visitorPage.getByText('R$ 120,00').last()).toBeVisible(opts);
    });

    await visitorContext.close();
  });

  test('an admin media change shows on the detail page', async ({ page, browser }) => {
    const productName = `Óleo Mídia ${RUN}`;
    const { productId } = await seedTestProduct(productName);

    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();

    // Warm cache on detail page
    await gotoUntilConverged(visitorPage, `/produtos/${productId}`, (opts) =>
      expect(visitorPage.locator('main').getByText(productName).last()).toBeVisible(opts),
    );

    // Admin adds a carousel photo
    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);
    const newMediaUrl = `https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80&run=${RUN}`;
    const addMediaRes = await page.request.post(`/api/admin/products/${productId}/media`, {
      data: {
        url: newMediaUrl,
        mediaType: 'CAROUSEL_PHOTO',
        displayOrder: 2,
      },
    });
    expect(addMediaRes.status()).toBe(201);

    // Visitor reloads detail page and verifies new media is in the DOM
    await gotoUntilConverged(visitorPage, `/produtos/${productId}`, async (opts) => {
      await expect(visitorPage.locator('main').getByText(productName).last()).toBeVisible(opts);
      await expect(visitorPage.locator(`img[src*="${RUN}"]`).first()).toBeAttached(opts);
    });

    await visitorContext.close();
  });
});
