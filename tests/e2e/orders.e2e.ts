import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';

const RUN = crypto.randomUUID().slice(0, 8);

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
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

/** Registers a fresh customer via the real API and returns their session + id. */
async function registerCustomer(page: Page, email: string): Promise<{ userId: string }> {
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
  await page.context().addCookies(cookiesFrom(res));

  const user = await db.orm.public.User.where({ email }).first();
  return { userId: user!.id };
}

async function seedProduct(): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    name: `Óleo E2E ${RUN}`,
    category: 'Óleo',
    tarotCard: 'A Estrela',
    description: 'Item de teste',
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
  return productId;
}

async function seedAddress(userId: string): Promise<string> {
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

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: `Óleo E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('Orders — place and view', () => {
  test('placing an order makes it appear in the profile order list', async ({ page }) => {
    const email = `orders-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const { userId } = await registerCustomer(page, email);
    const addressId = await seedAddress(userId);
    const productId = await seedProduct();

    // Place the order through the same route the checkout UI calls — a real,
    // full order-creation transaction, not a direct DB insert.
    const orderRes = await page.request.post('/api/orders', {
      data: { addressId, couponCodes: [], lines: [{ productId, quantity: 2 }], shipping: 10 },
    });
    expect(orderRes.status()).toBe(201);
    const { data: order } = await orderRes.json();

    await page.goto('/perfil');
    await page.getByRole('button', { name: 'Meus Pedidos' }).click();

    await expect(page.getByText(`Pedido ${order.id}`)).toBeVisible();
    await expect(page.getByText('Aguardando Pagamento')).toBeVisible();
  });

  test('/pedido/[id] shows the order breakdown and a way to resume payment', async ({ page }) => {
    const email = `orders-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const { userId } = await registerCustomer(page, email);
    const addressId = await seedAddress(userId);
    const productId = await seedProduct();

    const orderRes = await page.request.post('/api/orders', {
      data: { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shipping: 5 },
    });
    const { data: order } = await orderRes.json();

    await page.goto(`/pedido/${order.id}`);

    await expect(page.getByRole('heading', { name: 'Aguardando pagamento' })).toBeVisible();
    await expect(page.getByText(new RegExp(`Pedido #${order.id.slice(0, 8)}`))).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeVisible();
    await expect(page.getByText('R$ 85,00')).toBeVisible(); // 80 + 5 shipping
  });

  test('a past order in the profile shows every applied promotion summing to the discount total', async ({ page }) => {
    const email = `orders-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const { userId } = await registerCustomer(page, email);
    const productId = await seedProduct();

    const orderId = crypto.randomUUID();
    await db.orm.public.Order.create({
      id: orderId,
      userId,
      status: 'DELIVERED',
      subtotal: '160.00',
      shipping: '10.00',
      discount: '15.00',
      total: '155.00',
      updatedAt: new Date(),
    });
    await db.orm.public.OrderItem.create({
      id: crypto.randomUUID(), orderId, productId, quantity: 2, price: '80.00',
    });
    await db.orm.public.OrderPromotion.create({
      id: crypto.randomUUID(), orderId, promotionId: null, code: `BEMVINDO${RUN}`,
      name: 'Boas-vindas', discountType: 'PERCENTAGE', value: '10', targetType: 'CART_TOTAL', appliedAmount: '10.00',
    });
    await db.orm.public.OrderPromotion.create({
      id: crypto.randomUUID(), orderId, promotionId: null, code: null,
      name: 'Frete fixo', discountType: 'FIXED', value: '5', targetType: 'CART_TOTAL', appliedAmount: '5.00',
    });
    await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId, status: 'DELIVERED' });

    await page.goto('/perfil');
    await page.getByRole('button', { name: 'Meus Pedidos' }).click();
    await page.getByRole('button', { name: 'Detalhes' }).click();

    await expect(page.getByText('Cupom Boas-vindas')).toBeVisible();
    await expect(page.getByText('Desconto Frete fixo')).toBeVisible();
    await expect(page.getByText('- R$ 10,00')).toBeVisible();
    await expect(page.getByText('- R$ 5,00')).toBeVisible();
    await expect(page.getByText('R$ 155,00')).toBeVisible();
  });
});
