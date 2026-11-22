import crypto from 'crypto';
import { test, expect } from './fixtures';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';
import { invalidateCatalogServerFree } from '../../src/lib/cache/catalogCache';
import { requestUntilConverged } from './cache-convergence';

const RUN = crypto.randomUUID().slice(0, 8);
const IMAGE = 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80';

async function seedProduct(name: string, description: string): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
    description,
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
      productId,
      url: IMAGE,
      mediaType,
      displayOrder: 0,
    });
  }
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: null,
    regularPrice: '99.90',
    status: 'ACTIVE',
  });
  await invalidateCatalogServerFree(productId);
  return productId;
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
  await invalidateCatalogServerFree();
});

test.describe('Catalog server rendering', () => {
  test('the raw HTML of the detail page and the listing holds name, price and description', async ({ request }) => {
    // Pre-warm /produtos so the running server's memoryCache holds a pre-seed catalog snapshot
    // within RedisTagCacheHandler's 3s refresh throttle (reproduces the parallel-worker race).
    const prewarm = await request.get('/produtos');
    expect(prewarm.status()).toBe(200);

    const name = `Servidor E2E ${RUN}`;
    const description = `Descrição renderizada no servidor ${RUN}.`;
    const productId = await seedProduct(name, description);

    // Out-of-process invalidation (`invalidateCatalogServerFree`) is observed by the live
    // `next start` server within `RedisTagCacheHandler`'s 3s tag-refresh throttle, so repeat
    // each request until the newly seeded product converges into the server-rendered HTML.
    await requestUntilConverged(request, `/produtos/${productId}`, async (detail) => {
      expect(detail.status()).toBe(200);
      const detailHtml = await detail.text();
      expect(detailHtml).toContain(name);
      expect(detailHtml).toContain(description);
      expect(detailHtml).toMatch(/99,90/);
      expect(detailHtml).toContain('og:title');
    });

    await requestUntilConverged(request, '/produtos', async (list) => {
      expect(list.status()).toBe(200);
      const listHtml = await list.text();
      expect(listHtml).toContain(name);
      expect(listHtml).toMatch(/99,90/);
    });
  });

  test('an unknown product id answers 404 and shows the not-found state', async ({ page }) => {
    const response = await page.goto(`/produtos/${crypto.randomUUID()}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByText('Produto não encontrado').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /ver todos os produtos/i })).toBeVisible();
  });
});
