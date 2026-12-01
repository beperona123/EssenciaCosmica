import crypto from 'crypto';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';

/** Shared buyer/order seeding for the order-page and accessibility e2e specs. */

export const BUYER_PASSWORD = 'StrongPassword123!';
export const VALID_CPF = '529.982.247-25';

export function cookiesFrom(res: APIResponse) {
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

/** Registers a fresh customer via the real API, signs this page's context in, and returns their id. */
export async function registerCustomer(page: Page, email: string, name: string): Promise<{ userId: string }> {
  await redis.set(`register_token:mock-token-${email}`, email, 'EX', 1800);
  const res = await page.request.post('/api/auth/register', {
    data: {
      agreeToTerms: true,
      registerToken: `mock-token-${email}`,
      email,
      password: BUYER_PASSWORD,
      name,
      phone: '(11) 99999-9999',
      cpf: VALID_CPF,
      address: { cep: '01001-000', street: 'Rua X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' },
    },
  });
  await page.context().addCookies(cookiesFrom(res));

  const user = await db.orm.public.User.where({ email }).first();
  return { userId: user!.id };
}

export async function seedProduct(name: string): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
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
  // product-media-required-to-sell: a product on sale has complete media
  // (1 catalog photo, 1 hover image, 6 carousel photos). Local assets, so no 404s.
  const media: Array<['CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO', number]> = [
    ['CATALOG_PHOTO', 0],
    ['CATALOG_GIF', 0],
    ...Array.from({ length: 6 }, (_, i): ['CAROUSEL_PHOTO', number] => ['CAROUSEL_PHOTO', i]),
  ];
  for (const [mediaType, displayOrder] of media) {
    await db.orm.public.ProductMedia.create({
      id: crypto.randomUUID(),
      productId,
      url: '/images/tile_bottom.webp',
      mediaType,
      displayOrder,
    });
  }
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: null,
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  const { invalidateCatalogServerFree } = await import('../../src/lib/cache/catalogCache');
  await invalidateCatalogServerFree(productId);
  return productId;
}

export async function seedAddress(userId: string): Promise<string> {
  // One main address per user (`Address_userId_main_key`): the new one takes over.
  await db.orm.public.Address.where({ userId, isMain: true }).updateAndCount({ isMain: false });
  const address = await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId,
    cep: '01000-000',
    street: 'Rua Teste',
    number: '100',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  });
  return address.id;
}

/**
 * No `ShippingRule` exists for 'SP' by default, so `POST /api/orders/quote`
 * would flat-fallback to a zero-priced estimate — too weak a check for "the
 * order total includes the quoted freight". Seeding one keeps tests
 * deterministic and independent of the shared `StoreConfig` singleton other
 * e2e specs (e.g. `admin-config.e2e.ts`) also edit concurrently.
 */
export async function seedShippingRule(): Promise<void> {
  const existing = await db.orm.public.ShippingRule.where({ state: 'SP' }).first();
  if (existing) {
    await db.orm.public.ShippingRule.where({ id: existing.id }).update({ price: '12.00', isActive: true });
  } else {
    await db.orm.public.ShippingRule.create({ id: crypto.randomUUID(), state: 'SP', price: '12.00', isActive: true });
  }
}

/**
 * `POST /api/orders` the way the checkout does it: quote the cart, then submit
 * the total it showed as `expectedTotal` (the server refuses a stale total with
 * 409 `PRICE_CHANGED`).
 */
export async function postOrder(
  page: Page,
  data: { addressId: string; couponCodes: string[]; lines: Array<{ productId: string; quantity: number }>; shippingServiceId: number },
) {
  const quote = await page.request.post('/api/orders/quote', { data });
  const expectedTotal = quote.status() === 200 ? ((await quote.json()).data.total as number) : 0;
  return page.request.post('/api/orders', { data: { ...data, expectedTotal } });
}

/** Places an order through the real checkout route (awaiting payment), as the signed-in buyer. */
export async function placeOrder(page: Page, addressId: string, productId: string, quantity = 1): Promise<{ id: string }> {
  const res = await postOrder(page, { addressId, couponCodes: [], lines: [{ productId, quantity }], shippingServiceId: 0 });
  if (res.status() !== 201) throw new Error(`order creation failed: ${res.status()} ${await res.text()}`);
  return (await res.json()).data;
}

/** A finished order inserted directly (paid/delivered or cancelled), for read-only views. */
export async function insertOrder(
  userId: string,
  productId: string,
  status: 'DELIVERED' | 'CANCELLED',
  cancellationReason: string | null = null,
): Promise<string> {
  const orderId = crypto.randomUUID();
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status,
    subtotal: '80.00',
    shipping: '12.00',
    discount: '0',
    total: '92.00',
    updatedAt: new Date(),
    ...(status === 'CANCELLED' ? { cancellationReason, cancelledAt: new Date().toISOString() } : {}),
  });
  await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId, productId, quantity: 1, price: '80.00' });
  await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId, status });
  return orderId;
}
