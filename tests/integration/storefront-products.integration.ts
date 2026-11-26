import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { GET as productsGET } from '@/app/api/products/route';
import { GET as productGET } from '@/app/api/products/[ref]/route';
import { testCategoryId } from './fixtures/category';
import { invalidateCatalogServerFree } from '@/lib/cache/catalogCache';
import { resolveSellableBatch } from '@/services/orders/resolveBatch';
import { ConflictError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';

// The storefront read path caches (catalog-data-cache). Fixtures write straight to
// the DB, bypassing the admin routes that invalidate, so each fixture write must
// invalidate like the e2e fixtures do — otherwise reads see a stale listing.

/** The nine descriptive fields mandatory on every product (design D1). */
async function seedProduct(over: {
  name?: string;
  category?: string;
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
} = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: over.name ?? `Produto ${id.slice(0, 8)}`,
    categoryId: await testCategoryId(over.category ?? 'Óleo'),
    tarotCard: 'A Estrela',
    description: 'Descrição de teste',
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
  await invalidateCatalogServerFree(id);
  return id;
}

async function seedBatch(
  productId: string,
  over: {
    status?: 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT';
    preSalePrice?: string | null;
    regularPrice?: string;
    availableQuantity?: number;
  } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id,
    productId,
    totalQuantity: 100,
    availableQuantity: over.availableQuantity ?? 100,
    preSalePrice: over.preSalePrice ?? null,
    regularPrice: over.regularPrice ?? '100.00',
    status: over.status ?? 'ACTIVE',
  });
  await invalidateCatalogServerFree(productId);
  return id;
}

async function seedMedia(
  productId: string,
  mediaType: 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO',
  url: string,
  displayOrder = 0,
): Promise<void> {
  await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url,
    mediaType,
    displayOrder,
  });
  await invalidateCatalogServerFree(productId);
}

function list() {
  return Promise.resolve(productsGET(new NextRequest('http://localhost/api/products')));
}

function detail(ref: string) {
  return Promise.resolve(
    productGET(new NextRequest(`http://localhost/api/products/${ref}`), { params: Promise.resolve({ ref }) }),
  );
}

describe('GET /api/products (DB integration)', () => {
  it('requires no authentication', async () => {
    const res = await list();
    expect(res.status).toBe(200);
  });

  it('returns identity fields, aromaNotesJson, resolved price, and AVAILABLE state for an ACTIVE batch', async () => {
    const productId = await seedProduct({
      name: 'Óleo Ativo',
      aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    });
    await seedBatch(productId, { status: 'ACTIVE', regularPrice: '80.00' });

    const res = await list();
    const { data } = await res.json();
    const item = data.find((p: { id: string }) => p.id === productId);
    expect(item).toBeDefined();
    expect(item.name).toBe('Óleo Ativo');
    expect(item.aromaNotesJson).toEqual([{ name: 'Lavanda', description: 'Calmante.' }]);
    expect(item.saleState).toBe('AVAILABLE');
    expect(item.pricing.finalPrice).toBe(80);
    expect(item.pricing.isDiscounted).toBe(false);
  });

  it('returns the pre-sale price and PRE_SALE state for a PRE_SALE batch', async () => {
    const productId = await seedProduct({ name: 'Óleo Pré-venda' });
    await seedBatch(productId, { status: 'PRE_SALE', preSalePrice: '60.00', regularPrice: '100.00' });

    const res = await list();
    const { data } = await res.json();
    const item = data.find((p: { id: string }) => p.id === productId);
    expect(item.saleState).toBe('PRE_SALE');
    expect(item.pricing.finalPrice).toBe(60);
    expect(item.pricing.basePrice).toBe(100);
    expect(item.pricing.isDiscounted).toBe(true);
  });

  it('returns OUT_OF_STOCK and no pricing for a product with no sellable batch, without failing the request', async () => {
    const productId = await seedProduct({ name: 'Óleo Sem Lote' });

    const res = await list();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    const item = data.find((p: { id: string }) => p.id === productId);
    expect(item.saleState).toBe('OUT_OF_STOCK');
    expect(item.pricing).toBeNull();
  });

  it('returns OUT_OF_STOCK for a product whose only batch is SOLD_OUT', async () => {
    const productId = await seedProduct({ name: 'Óleo Esgotado' });
    await seedBatch(productId, { status: 'SOLD_OUT', availableQuantity: 0 });

    const res = await list();
    const { data } = await res.json();
    const item = data.find((p: { id: string }) => p.id === productId);
    expect(item.saleState).toBe('OUT_OF_STOCK');
  });

  it('maps ProductMedia rows to cardImage/cardHoverGif/galleryImages', async () => {
    const productId = await seedProduct({ name: 'Óleo com Mídia' });
    await seedBatch(productId, { status: 'ACTIVE' });
    await seedMedia(productId, 'CATALOG_PHOTO', 'https://example.com/card.jpg');
    await seedMedia(productId, 'CATALOG_GIF', 'https://example.com/hover.gif');
    await seedMedia(productId, 'CAROUSEL_PHOTO', 'https://example.com/g2.jpg', 1);
    await seedMedia(productId, 'CAROUSEL_PHOTO', 'https://example.com/g1.jpg', 0);

    const res = await list();
    const { data } = await res.json();
    const item = data.find((p: { id: string }) => p.id === productId);
    expect(item.media.cardImage).toBe('https://example.com/card.jpg');
    expect(item.media.cardHoverGif).toBe('https://example.com/hover.gif');
    expect(item.media.galleryImages).toEqual(['https://example.com/g1.jpg', 'https://example.com/g2.jpg']);
  });
});

describe('GET /api/products/[ref] (DB integration)', () => {
  it('requires no authentication', async () => {
    const productId = await seedProduct();
    const res = await detail(productId);
    expect(res.status).toBe(200);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await detail(crypto.randomUUID());
    expect(res.status).toBe(404);
  });

  it('Scenario: product by slug - a slug reference returns the product and its slug', async () => {
    const productId = await seedProduct();
    await seedBatch(productId, { status: 'ACTIVE' });

    const res = await detail(`slug-${productId}`);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({ id: productId, slug: `slug-${productId}` });
  });

  it('Scenario: legacy link - the product id still resolves to the same product', async () => {
    const productId = await seedProduct();

    const res = await detail(productId);
    const { data } = await res.json();
    expect(data).toMatchObject({ id: productId, slug: `slug-${productId}` });
  });

  it('Scenario: unknown slug - returns 404', async () => {
    const res = await detail('nao-existe-mesmo');
    expect(res.status).toBe(404);
  });

  it('returns 404 NOT_FOUND (never 500) without querying the database for a NUL-byte ref', async () => {
    const productOrm = db.orm.public.Product;
    const originalWhere = productOrm.where;
    let whereCalls = 0;
    productOrm.where = ((...args: Parameters<typeof originalWhere>) => {
      whereCalls += 1;
      return originalWhere.apply(productOrm, args);
    }) as typeof originalWhere;
    try {
      const res = await productGET(new NextRequest('http://localhost/api/products/a%00b'), {
        params: Promise.resolve({ ref: 'a\0b' }),
      });
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toEqual({ error: 'Produto não encontrado.', code: 'NOT_FOUND' });
      expect(whereCalls).toBe(0);
    } finally {
      productOrm.where = originalWhere;
    }
  });

  it('applies the same price/state rules as the list', async () => {
    const productId = await seedProduct();
    await seedBatch(productId, { status: 'PRE_SALE', preSalePrice: '45.00', regularPrice: '90.00' });

    const res = await detail(productId);
    const { data } = await res.json();
    expect(data.saleState).toBe('PRE_SALE');
    expect(data.pricing.finalPrice).toBe(45);
  });

  it('includes every descriptive field verbatim from Product', async () => {
    const productId = await seedProduct({
      ritualGuidance: 'Aplique respirando fundo.',
      ingredients: 'Óleos vegetais e essenciais.',
      compositionInci: 'Lavandula angustifolia oil',
      precautions: 'Evite contato com os olhos.',
      aromaNotesJson: [{ name: 'Sândalo', description: 'Amadeirado.' }],
      ritualPrePhrase: 'Antes de aplicar,',
      ritualPhrase: 'respire fundo.',
      ritualComplementaryText: 'Que seja.',
    });
    await seedBatch(productId, { status: 'ACTIVE' });

    const res = await detail(productId);
    const { data } = await res.json();
    expect(data.ritualGuidance).toBe('Aplique respirando fundo.');
    expect(data.ingredients).toBe('Óleos vegetais e essenciais.');
    expect(data.compositionInci).toBe('Lavandula angustifolia oil');
    expect(data.precautions).toBe('Evite contato com os olhos.');
    expect(data.aromaNotesJson).toEqual([{ name: 'Sândalo', description: 'Amadeirado.' }]);
    expect(data.ritualPrePhrase).toBe('Antes de aplicar,');
    expect(data.ritualPhrase).toBe('respire fundo.');
    expect(data.ritualComplementaryText).toBe('Que seja.');
  });
});

describe('category read-path — Product.categoryId resolves to Category.name (product-categories)', () => {
  it('returns the related Category.name as the plain category string on list and detail', async () => {
    const categoryName = `Blend ${crypto.randomUUID().slice(0, 8)}`;
    const productId = await seedProduct({ category: categoryName });

    const listed = (await (await list()).json()).data.find((p: { id: string }) => p.id === productId);
    const detailed = (await (await detail(productId)).json()).data;

    expect(listed.category).toBe(categoryName);
    expect(detailed.category).toBe(categoryName);
    expect(detailed).not.toHaveProperty('categoryId');
  });

  // fix-inactive-category-catalog (AD18): the product keeps its categoryId, but
  // the storefront hides it. Test gap: no catalog spec ever deactivated a category
  // while asserting what the storefront shows.
  it('keeps the categoryId after deactivation while the storefront hides the product', async () => {
    const categoryName = `Aposentada ${crypto.randomUUID().slice(0, 8)}`;
    const productId = await seedProduct({ category: categoryName });
    await seedBatch(productId);
    const categoryId = await testCategoryId(categoryName);
    await db.orm.public.Category.where({ id: categoryId }).update({ isActive: false, updatedAt: new Date() });
    await invalidateCatalogServerFree(productId);

    expect((await db.orm.public.Product.where({ id: productId }).first())?.categoryId).toBe(categoryId);
    expect((await detail(productId)).status).toBe(404);
    const listed = (await (await list()).json()).data.map((p: { id: string }) => p.id);
    expect(listed).not.toContain(productId);
  });

  it('refuses to sell (quote, order, reservation) a product whose category is inactive', async () => {
    const categoryName = `Inativa ${crypto.randomUUID().slice(0, 8)}`;
    const productId = await seedProduct({ category: categoryName });
    await seedBatch(productId);
    const categoryId = await testCategoryId(categoryName);
    await db.orm.public.Category.where({ id: categoryId }).update({ isActive: false, updatedAt: new Date() });

    const attempt = resolveSellableBatch(productId);
    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toThrow('Este produto não está mais à venda.');
  });
});

type OrderStatusName =
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_APPROVED'
  | 'SEPARATING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REPLACED';

async function seedBuyer(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email: `buyer-order-${id}@test.com`,
    name: 'Comprador',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  return id;
}

async function seedSale(
  userId: string,
  productId: string,
  status: OrderStatusName,
  quantity: number,
): Promise<string> {
  const orderId = crypto.randomUUID();
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status,
    subtotal: '100.00',
    shipping: '0.00',
    discount: '0.00',
    total: '100.00',
    postedAt: null,
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity,
    price: '100.00',
  });
  return orderId;
}

async function listedIds(only: readonly string[]): Promise<string[]> {
  const { data } = await (await list()).json();
  return data
    .map((p: { id: string }) => p.id)
    .filter((id: string) => only.includes(id));
}

describe('GET /api/products browse order (catalog-availability-sales-order)', () => {
  it('Scenario: Unavailable products always last - a sold-out best seller sits after an available product with no sales', async () => {
    const tag = crypto.randomUUID().slice(0, 6);
    const userId = await seedBuyer();
    // Seeded available-first: the old createdAt-desc order would list the sold-out one first.
    const available = await seedProduct({ name: `Z Disponível ${tag}` });
    await seedBatch(available, { status: 'ACTIVE' });
    await new Promise((resolve) => setTimeout(resolve, 25)); // distinct createdAt
    const soldOut = await seedProduct({ name: `A Esgotado ${tag}` });
    await seedBatch(soldOut, { status: 'SOLD_OUT', availableQuantity: 0 });
    await seedSale(userId, soldOut, 'DELIVERED', 40);
    await invalidateCatalogServerFree([soldOut, available]);

    expect(await listedIds([soldOut, available])).toEqual([available, soldOut]);
  });

  it('Scenario: Unpaid and cancelled orders do not count - only paid statuses rank a product', async () => {
    const tag = crypto.randomUUID().slice(0, 6);
    const userId = await seedBuyer();
    const paid = await seedProduct({ name: `B Pago ${tag}` });
    await seedBatch(paid);
    const unpaidOnly = await seedProduct({ name: `A Sem Pago ${tag}` });
    await seedBatch(unpaidOnly);
    await seedSale(userId, unpaidOnly, 'AWAITING_PAYMENT', 30);
    await seedSale(userId, unpaidOnly, 'CANCELLED', 30);
    await seedSale(userId, unpaidOnly, 'REPLACED', 30);
    await seedSale(userId, paid, 'PAYMENT_APPROVED', 1);
    await invalidateCatalogServerFree([unpaidOnly, paid]);

    expect(await listedIds([unpaidOnly, paid])).toEqual([paid, unpaidOnly]);
  });

  it('Scenario: Best seller first, no sales figure on the card', async () => {
    const tag = crypto.randomUUID().slice(0, 6);
    const userId = await seedBuyer();
    const many = await seedProduct({ name: `B Muitas ${tag}` });
    await seedBatch(many);
    const few = await seedProduct({ name: `A Poucas ${tag}` });
    await seedBatch(few);
    await seedSale(userId, few, 'SEPARATING', 1);
    await seedSale(userId, many, 'SHIPPED', 2);
    await seedSale(userId, many, 'DELIVERED', 3);
    await invalidateCatalogServerFree([few, many]);

    const { data } = await (await list()).json();
    expect(await listedIds([few, many])).toEqual([many, few]);
    const item = data.find((p: { id: string }) => p.id === many);
    expect(JSON.stringify(item)).not.toMatch(/sold|units/i);
  });

  it('Scenario: Payment confirmation reorders the list - the next read after confirmPayment ranks the product first, and a duplicate confirmation counts once', async () => {
    const tag = crypto.randomUUID().slice(0, 6);
    const userId = await seedBuyer();
    const first = await seedProduct({ name: `A Primeiro ${tag}` });
    await seedBatch(first);
    const second = await seedProduct({ name: `B Segundo ${tag}` });
    await seedBatch(second);
    const orderId = await seedSale(userId, second, 'AWAITING_PAYMENT', 1);
    await invalidateCatalogServerFree([first, second]);
    expect(await listedIds([first, second])).toEqual([first, second]); // primes the cache

    await OrderService.confirmPayment(orderId);
    expect(await listedIds([first, second])).toEqual([second, first]);

    const again = await OrderService.confirmPayment(orderId);
    expect(again.changed).toBe(false);
    expect(await listedIds([first, second])).toEqual([second, first]);
  });

  it('Scenario: leaving a paid status refreshes the order - cancelling the only paid sale drops the product back', async () => {
    const tag = crypto.randomUUID().slice(0, 6);
    const userId = await seedBuyer();
    const first = await seedProduct({ name: `A Primeiro ${tag}` });
    await seedBatch(first);
    const second = await seedProduct({ name: `B Segundo ${tag}` });
    await seedBatch(second);
    const orderId = await seedSale(userId, second, 'PAYMENT_APPROVED', 1);
    await invalidateCatalogServerFree([first, second]);
    expect(await listedIds([first, second])).toEqual([second, first]);

    await OrderService.cancelOrder(orderId, 'teste', {
      actor: 'admin',
      actorUserId: userId,
    });

    expect(await listedIds([first, second])).toEqual([first, second]);
  });
});
