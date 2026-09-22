import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';

const RUN = crypto.randomUUID().slice(0, 8);
const PRODUCT_NAME = `Reserva E2E ${RUN}`;

function generateValidCPF() {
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

function cookiesFrom(res: APIResponse) {
  const setCookies = res
    .headersArray()
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return {
      name: name!,
      value: value!,
      domain: 'localhost',
      path: '/',
      httpOnly: c.includes('HttpOnly'),
      secure: c.includes('Secure'),
    };
  });
}

/** Registers a fresh customer through the real API and carries the session cookies into the page. */
async function registerCustomer(page: Page, email: string): Promise<void> {
  const password = 'StrongPassword123!';
  await redis.set(`register_token:mock-token-${email}`, email, 'EX', 1800);
  const res = await page.request.post('/api/auth/register', {
    data: {
      registerToken: `mock-token-${email}`,
      email,
      password,
      name: `Cliente ${RUN}`,
      phone: '(11) 99999-9999',
      cpf: generateValidCPF(),
      address: { cep: '01001-000', street: 'Rua X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' },
    },
  });
  expect(res.ok()).toBeTruthy();
  await page.context().addCookies(cookiesFrom(res));
}

async function seedBatch(availableQuantity: number): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    name: PRODUCT_NAME,
    categoryId: await testCategoryId('Vela'),
    tarotCard: 'A Lua',
    description: 'Item de teste de reserva',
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
    stock: availableQuantity,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: availableQuantity,
    availableQuantity,
    preSalePrice: null,
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  return { productId, batchId };
}

function cartStorage(productId: string, quantity: number) {
  return JSON.stringify({
    state: {
      items: [
        {
          productId,
          name: PRODUCT_NAME,
          category: 'Vela',
          image: '/images/placeholder.png',
          price: 80,
          quantity,
        },
      ],
    },
    version: 0,
  });
}

test.afterAll(async () => {
  const rows = await db.orm.public.Product.where({ name: PRODUCT_NAME }).all();
  for (const p of rows) {
    await db.orm.public.Batch.where({ productId: p.id }).all().then((bs) =>
      Promise.all(bs.map((b) => db.orm.public.Batch.where({ id: b.id }).delete().catch(() => {}))),
    );
    await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  }
});

test.describe('Cart stock reservation', () => {
  test('shows the reservation countdown on checkout and in the mini-cart', async ({ page }) => {
    const email = `resv-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(50);

    // Hold stock; carry the minted cartToken cookie into the browser context.
    const res = await page.request.put('/api/cart/reservations', { data: { batchId, quantity: 2 } });
    expect(res.status()).toBe(200);
    expect((await res.json()).granted).toBe(2);
    await page.context().addCookies(cookiesFrom(res));

    // Seed the client cart so the non-empty branch (and the hook's lines) render.
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key as string, value as string),
      ['cart-storage', cartStorage(productId, 2)],
    );

    await page.goto('/carrinho');
    await expect(page.getByText(PRODUCT_NAME).first()).toBeVisible();
    const countdown = page.getByTestId('reservation-countdown').first();
    await expect(countdown).toBeVisible();
    await expect(countdown).toHaveText(/Reservado por \d{2}:\d{2}/);

    // Same countdown in the header mini-cart (home is not auth-gated).
    await page.goto('/');
    await page.getByTestId('header-cart-trigger').click();
    await expect(page.getByTestId('reservation-countdown').first()).toBeVisible();
  });

  test("one cart's hold reduces another cart's available-to-promise", async ({ browser }) => {
    const { batchId } = await seedBatch(10);

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      const a = await ctxA.request.put('/api/cart/reservations', { data: { batchId, quantity: 4 } });
      expect(await a.json()).toMatchObject({ granted: 4, shortfall: 0 });

      const b = await ctxB.request.put('/api/cart/reservations', { data: { batchId, quantity: 8 } });
      expect(await b.json()).toMatchObject({ granted: 6, requested: 8, shortfall: 2 });

      // After A releases, B can take the rest.
      await ctxA.request.put('/api/cart/reservations', { data: { batchId, quantity: 0 } });
      await ctxB.request.put('/api/cart/reservations', { data: { batchId, quantity: 0 } });
      const b2 = await ctxB.request.put('/api/cart/reservations', { data: { batchId, quantity: 10 } });
      expect((await b2.json()).granted).toBe(10);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
