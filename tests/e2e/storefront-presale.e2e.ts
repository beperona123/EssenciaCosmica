import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';
import { invalidateCatalogServerFree } from '../../src/lib/cache/catalogCache';
import { VALID_CPF } from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);

function cookiesFrom(res: APIResponse) {
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

/** Registers a fresh customer through the real API and carries the session cookies into the page — `/carrinho` is auth-gated. */
async function registerCustomer(page: Page, email: string): Promise<void> {
  const password = 'StrongPassword123!';
  await redis.set(`register_token:mock-token-${email}`, email, 'EX', 1800);
  const res = await page.request.post('/api/auth/register', {
    data: {
      agreeToTerms: true,
      registerToken: `mock-token-${email}`,
      email,
      password,
      name: `Cliente ${RUN}`,
      phone: '(11) 99999-9999',
      cpf: VALID_CPF,
      address: { cep: '01001-000', street: 'Rua X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' },
    },
  });
  expect(res.ok()).toBeTruthy();
  await page.context().addCookies(cookiesFrom(res));
}

/** The nine descriptive fields mandatory on every product (design D1). */
async function seedProduct(over: {
  name: string;
  volume?: string;
  netWeight?: string;
  aromaNotesJson?: Array<{ name: string; description: string }>;
  ritualGuidance?: string;
  ingredients?: string;
  compositionInci?: string;
  precautions?: string;
  ritualPrePhrase?: string;
  ritualPhrase?: string;
  ritualComplementaryText?: string;
}): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: over.name,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
    description: 'Item de teste do catálogo.',
    volume: over.volume ?? '10ml',
    netWeight: over.netWeight ?? '9g',
    aromaNotesJson: over.aromaNotesJson ?? [{ name: 'Lavanda', description: 'Calmante.' }],
    ritualGuidance: over.ritualGuidance ?? 'Aplique respirando fundo.',
    ingredients: over.ingredients ?? 'Óleos vegetais e essenciais.',
    compositionInci: over.compositionInci ?? 'Lavandula angustifolia oil',
    precautions: over.precautions ?? 'Evite contato com os olhos.',
    ritualPrePhrase: over.ritualPrePhrase ?? 'Antes de aplicar,',
    ritualPhrase: over.ritualPhrase ?? 'respire fundo.',
    ritualComplementaryText: over.ritualComplementaryText ?? 'Que seja.',
    price: 0,
    stock: 0,
    updatedAt: new Date(),
  });
  await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url: 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=600&q=80',
    mediaType: 'CATALOG_PHOTO',
    displayOrder: 0,
  });
  // Also a CAROUSEL_PHOTO — the cart line's `image` comes from
  // `media.galleryImages[0]`, and next/image throws on an undefined `src`.
  await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url: 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80',
    mediaType: 'CAROUSEL_PHOTO',
    displayOrder: 0,
  });
  return productId;
}

async function seedBatch(
  productId: string,
  over: { status: 'PRE_SALE' | 'ACTIVE'; preSalePrice?: string | null; regularPrice: string },
): Promise<void> {
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: over.preSalePrice ?? null,
    regularPrice: over.regularPrice,
    status: over.status,
  });
  await invalidateCatalogServerFree(productId);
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

test.describe('Storefront pre-sale pricing and display', () => {
  test('a PRE_SALE product shows the pre-sale badge and price on the listing and detail page, and can be added to the cart at that price', async ({ page }) => {
    const email = `presale-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);

    const name = `Antecipado E2E ${RUN}`;
    const productId = await seedProduct({ name });
    await seedBatch(productId, { status: 'PRE_SALE', preSalePrice: '59.90', regularPrice: '99.90' });

    const card = page.locator('div.group').filter({ hasText: name }).first();
    // The listing is rendered on the server from the cached catalog; the cache picks up an
    // out-of-process invalidation within its 3s tag-refresh throttle, so reload until it does.
    await expect(async () => {
      // Do not wait for external seeded product images (`load` hangs when picsum.photos stalls);
      // `expect(card).toBeVisible()` below waits for SSR/hydration rendering.
      await page.goto('/produtos', { waitUntil: 'domcontentloaded' });
      await expect(card).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await expect(card.getByText('Pré-venda').first()).toBeVisible();
    await expect(card.getByText(/59,90/).first()).toBeVisible();

    await page.goto(`/produtos/${productId}`);
    await expect(page.locator('main').getByText(name).last()).toBeVisible();
    await expect(page.getByText('Pré-venda').first()).toBeVisible();
    await expect(page.getByText(/59,90/).first()).toBeVisible();

    await page.getByRole('button', { name: /adicionar ao carrinho/i }).click();
    await expect(page.getByText(/produto adicionado ao carrinho/i)).toBeVisible();

    await page.goto('/carrinho');
    await expect(page.getByText(name).first()).toBeVisible();
    await expect(page.getByText(/59,90/).first()).toBeVisible();
  });

  test('an ACTIVE product shows the regular price with no pre-sale badge', async ({ page }) => {
    const name = `Ativo E2E ${RUN}`;
    const productId = await seedProduct({ name });
    await seedBatch(productId, { status: 'ACTIVE', regularPrice: '79.90' });

    await page.goto(`/produtos/${productId}`);
    await expect(page.locator('main').getByText(name).last()).toBeVisible();
    await expect(page.getByText(/79,90/).first()).toBeVisible();
    await expect(page.getByText('Pré-venda')).toHaveCount(0);
  });

  test('a fully-populated product shows every descriptive block on its detail page', async ({ page }) => {
    const name = `Completo E2E ${RUN}`;
    const productId = await seedProduct({
      name,
      aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante e relaxante.' }],
      ritualGuidance: 'Aplique respirando fundo e definindo sua intenção.',
      ingredients: 'Óleos vegetais e essenciais 100% naturais.',
      compositionInci: 'Lavandula angustifolia oil',
      precautions: 'Evite contato com os olhos e mucosas.',
      ritualPrePhrase: 'Ao aplicar, respire fundo e diga em voz alta:',
      ritualPhrase: 'Eu acolho a calma em cada respiração.',
      ritualComplementaryText: 'A intenção transforma o ritual em prática significativa.',
    });
    await seedBatch(productId, { status: 'ACTIVE', regularPrice: '89.90' });

    await page.goto(`/produtos/${productId}`);
    await expect(page.locator('main').getByText(name).last()).toBeVisible();

    await expect(page.getByText('Notas de aroma')).toBeVisible();
    await expect(page.getByText('Calmante e relaxante.')).toBeVisible();
    await expect(page.getByText('Ritual', { exact: true })).toBeVisible();
    await expect(page.getByText('Eu acolho a calma em cada respiração.')).toBeVisible();
    // "Conteúdo"/"Modo de Uso"/"Precauções" render once for mobile (DOM-first,
    // hidden at this desktop viewport) and once for desktop (DOM-last,
    // visible) — assert the visible (last) instance.
    await expect(page.getByText('Modo de Uso').last()).toBeVisible();
    await expect(page.getByText('Aplique respirando fundo e definindo sua intenção.').last()).toBeVisible();
    await expect(page.getByText('Composição (PT)').last()).toBeVisible();
    await expect(page.getByText('Composição (INCI)').last()).toBeVisible();
    await expect(page.getByText('Precauções').last()).toBeVisible();
    await expect(page.getByText('Evite contato com os olhos e mucosas.').last()).toBeVisible();
  });
});
