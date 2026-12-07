import crypto from 'crypto';
import { test, expect } from './fixtures';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';
import { invalidateCatalogServerFree } from '../../src/lib/cache/catalogCache';
import { expectHydrated } from './hydration';
import { gotoUntilConverged } from './cache-convergence';

const RUN = crypto.randomUUID().slice(0, 8);
const IMAGE = 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80';

async function seedProduct(name: string): Promise<{ id: string; slug: string }> {
  const id = crypto.randomUUID();
  const slug = `motion-${id.slice(0, 8)}`;
  await db.orm.public.Product.create({
    id,
    slug,
    name,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
    description: `Descrição E2E ${RUN}`,
    volume: '10ml',
    netWeight: '9g',
    aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    ritualGuidance: 'Aplique respirando fundo.',
    ingredients: 'Óleos vegetais e essenciais.',
    compositionInci: 'Lavandula angustifolia oil',
    precautions: 'Evite contato com os olhos.',
    ritualPrePhrase: 'Antes de aplicar,',
    ritualPhrase: 'respire fundo.',
    ritualComplementaryText: 'Que seja.',
    price: 0,
    stock: 0,
    updatedAt: new Date(),
  });
  for (const mediaType of ['CATALOG_PHOTO', 'CAROUSEL_PHOTO'] as const) {
    await db.orm.public.ProductMedia.create({
      id: crypto.randomUUID(),
      productId: id,
      url: IMAGE,
      mediaType,
      displayOrder: 0,
    });
  }
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId: id,
    totalQuantity: 20,
    availableQuantity: 20,
    preSalePrice: null,
    regularPrice: '99.90',
    status: 'ACTIVE',
  });
  await invalidateCatalogServerFree(id);
  return { id, slug };
}

test.describe('Page View Transitions & Skeletons (page-view-transitions-and-skeletons)', () => {
  test.describe.configure({ mode: 'serial' });

  let product: { id: string; slug: string };
  const productName = `Blend Motion ${RUN}`;

  test.beforeAll(async () => {
    product = await seedProduct(productName);
  });

  test.afterAll(async () => {
    const rows = await db.orm.public.Product.where((p) => p.name.ilike('Blend Motion %')).all();
    for (const p of rows) {
      const media = await db.orm.public.ProductMedia.where({ productId: p.id }).all();
      await Promise.all(media.map((m) => db.orm.public.ProductMedia.where({ id: m.id }).delete().catch(() => {})));
      const batches = await db.orm.public.Batch.where({ productId: p.id }).all();
      await Promise.all(batches.map((b) => db.orm.public.Batch.where({ id: b.id }).delete().catch(() => {})));
      await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
    }
    await invalidateCatalogServerFree(product.id);
  });

  test('navigation never blocks with a curtain, keeps header anchored, and supports forward/back', async ({ page }) => {
    await gotoUntilConverged(page, '/produtos', (opts) =>
      expect(page.locator(`a[href="/produtos/${product.slug}"]`).first()).toBeVisible(opts),
    );
    await expectHydrated(page.locator('header.ec-site-header'));

    // Site header stays outside page crossfades via view-transition-name and
    // persists across customer navigations (mounted once in (customer)/layout.tsx).
    const headerVtName = await page.locator('header.ec-site-header').evaluate((el) => {
      (window as unknown as { __ecHeaderNode?: Element }).__ecHeaderNode = el;
      return window.getComputedStyle(el).getPropertyValue('view-transition-name').trim();
    });
    expect(headerVtName).toBe('ec-site-header');

    // No curtain overlay exists anywhere in the DOM.
    await expect(page.locator('[data-testid="page-transition-overlay"]')).toHaveCount(0);

    // Forward: catalog -> product detail
    const cardLink = page.locator(`a[href="/produtos/${product.slug}"]`).first();
    await expect(cardLink).toBeVisible();
    await cardLink.click();
    await expect(page).toHaveURL(new RegExp(`/produtos/${product.slug}$`), { timeout: 10000 });
    await expect(page.getByRole('heading', { name: productName }).and(page.locator(':visible')).first()).toBeVisible();
    await expect(page.locator('[data-testid="page-transition-overlay"]')).toHaveCount(0);

    // The exact same <header> DOM node stayed mounted across the route change.
    const headerPersistedForward = await page.evaluate(
      () => (window as unknown as { __ecHeaderNode?: Element }).__ecHeaderNode === document.querySelector('header.ec-site-header'),
    );
    expect(headerPersistedForward).toBe(true);

    // Back: product detail -> catalog
    await page.goBack();
    await expect(page).toHaveURL(/\/produtos$/, { timeout: 10000 });
    await expect(page.getByPlaceholder(/Pesquisar produtos/i)).toBeVisible();

    const headerPersistedBack = await page.evaluate(
      () => (window as unknown as { __ecHeaderNode?: Element }).__ecHeaderNode === document.querySelector('header.ec-site-header'),
    );
    expect(headerPersistedBack).toBe(true);

    // Forward again via browser history
    await page.goForward();
    await expect(page).toHaveURL(new RegExp(`/produtos/${product.slug}$`), { timeout: 10000 });
    await expect(page.getByRole('heading', { name: productName }).and(page.locator(':visible')).first()).toBeVisible();
  });

  test('rapid clicks settle cleanly without blocking or getting stuck on a skeleton', async ({ page }) => {
    await page.goto('/');
    await expectHydrated(page.locator('header.ec-site-header'));

    const catalogLink = page.locator('a[href="/produtos"]').first();
    await expect(catalogLink).toBeVisible();
    await catalogLink.click();
    await expect(page).toHaveURL(/\/produtos$/, { timeout: 10000 });

    const productLink = page.locator(`a[href="/produtos/${product.slug}"]`).first();
    await expect(productLink).toBeVisible();
    await productLink.click();
    await expect(page).toHaveURL(new RegExp(`/produtos/${product.slug}$`), { timeout: 10000 });

    // Once settled, no route skeleton remains on screen.
    await expect(page.locator('[data-route-skeleton]')).toHaveCount(0);
  });

  test('respects prefers-reduced-motion: reduce during navigation and disables shimmer motion', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      await page.goto('/produtos');
      await expectHydrated(page.locator('header.ec-site-header'));

      // Verify reduced-motion CSS disables skeleton shimmer animation.
      const skeletonAnimation = await page.evaluate(() => {
        const el = document.createElement('div');
        el.className = 'ec-skeleton ec-skeleton-light';
        document.body.appendChild(el);
        const anim = window.getComputedStyle(el).animationName;
        el.remove();
        return anim;
      });
      expect(skeletonAnimation).toBe('none');

      // Navigation still completes cleanly under reduced motion.
      const cardLink = page.locator(`a[href="/produtos/${product.slug}"]`).first();
      await expect(cardLink).toBeVisible();
      await cardLink.click();
      await expect(page).toHaveURL(new RegExp(`/produtos/${product.slug}$`), { timeout: 10000 });
      await expect(page.getByRole('heading', { name: productName }).and(page.locator(':visible')).first()).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('stays responsive under 4x CPU throttling on mobile viewport', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    try {
      await page.goto('/produtos');
      await expectHydrated(page.locator('header.ec-site-header'));

      const cardLink = page.locator(`a[href="/produtos/${product.slug}"]`).first();
      await expect(cardLink).toBeVisible();
      await cardLink.click();
      await expect(page).toHaveURL(new RegExp(`/produtos/${product.slug}$`), { timeout: 15000 });
      await expect(page.getByRole('heading', { name: productName }).and(page.locator(':visible')).first()).toBeVisible();
      await expect(page.locator('[data-route-skeleton]')).toHaveCount(0);
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => undefined);
      await context.close();
    }
  });
});
