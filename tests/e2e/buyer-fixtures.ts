import crypto from 'crypto';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';

/** Shared buyer/order seeding for the order-page and accessibility e2e specs. */

export const BUYER_PASSWORD = 'StrongPassword123!';

export function generateValidCPF() {
  const n = () => Math.floor(Math.random() * 9);
  const n1 = n(), n2 = n(), n3 = n(), n4 = n(), n5 = n(), n6 = n(), n7 = n(), n8 = n(), n9 = n();
  let d1 = n9 * 2 + n8 * 3 + n7 * 4 + n6 * 5 + n5 * 6 + n4 * 7 + n3 * 8 + n2 * 9 + n1 * 10;
  d1 = 11 - (d1 % 11);
  if (d1 >= 10) d1 = 0;
  let d2 = d1 * 2 + n9 * 3 + n8 * 4 + n7 * 5 + n6 * 6 + n5 * 7 + n4 * 8 + n3 * 9 + n2 * 10 + n1 * 11;
  d2 = 11 - (d2 % 11);
  if (d2 >= 10) d2 = 0;
  return `${n1}${n2}${n3}.${n4}${n5}${n6}.${n7}${n8}${n9}-${d1}${d2}`;
}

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
      registerToken: `mock-token-${email}`,
      email,
      password: BUYER_PASSWORD,
      name,
      phone: '(11) 99999-9999',
      cpf: generateValidCPF(),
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
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: null,
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  const { invalidateTagsServerFree, CACHE_TAGS } = await import('../../src/lib/cache/serverFreeInvalidate');
  await invalidateTagsServerFree([CACHE_TAGS.CATALOG, 'products', `product:${productId}`]);
  return productId;
}

export async function seedAddress(userId: string): Promise<string> {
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

/** Places an order through the real checkout route (awaiting payment), as the signed-in buyer. */
export async function placeOrder(page: Page, addressId: string, productId: string, quantity = 1): Promise<{ id: string }> {
  const res = await page.request.post('/api/orders', {
    data: { addressId, couponCodes: [], lines: [{ productId, quantity }], shippingServiceId: 0 },
  });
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
