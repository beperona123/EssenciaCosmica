import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as dashboardGET } from '@/app/api/admin/dashboard/route';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-dash-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Dash Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function call(token: string, qs = '') {
  return Promise.resolve(
    dashboardGET(
      new NextRequest(`http://localhost/api/admin/dashboard${qs}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    ),
  );
}

let productSeq = 0;
async function seedProduct(name?: string) {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: name ?? `Produto ${(productSeq += 1)}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'The Star',
    description: 'x',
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

type BatchStatus = 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT';
async function seedBatch(productId: string, status: BatchStatus, availableQuantity = 20) {
  const id = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id,
    productId,
    status,
    totalQuantity: 100,
    availableQuantity,
    regularPrice: '50',
  });
  return id;
}

async function seedCustomer(createdAt: Date) {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email: `c-${id}@test.com`,
    name: 'Cliente',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    createdAt,
    updatedAt: createdAt,
  });
  return id;
}

import { OrderStatus } from '../../src/lib/constants/order-status';
import { testCategoryId } from './fixtures/category';

async function seedOrder(opts: {
  userId: string;
  status: OrderStatus;
  total: number;
  createdAt: Date;
  items?: Array<{ productId: string; quantity: number; price: number }>;
  paidViaRecreation?: boolean;
}) {
  const id = crypto.randomUUID();
  await db.orm.public.Order.create({
    id,
    userId: opts.userId,
    status: opts.status,
    subtotal: String(opts.total),
    shipping: '0',
    discount: '0',
    total: String(opts.total),
    createdAt: opts.createdAt,
    updatedAt: opts.createdAt,
    paidViaRecreation: opts.paidViaRecreation ?? false,
  });
  for (const it of opts.items ?? []) {
    await db.orm.public.OrderItem.create({
      id: crypto.randomUUID(),
      orderId: id,
      productId: it.productId,
      quantity: it.quantity,
      price: String(it.price),
    });
  }
  return id;
}

beforeEach(async () => {
  await db.runtime().execute(
    db.raw.sql`TRUNCATE TABLE "OrderItem", "Order", "Batch", "Promotion", "Product" CASCADE`.affectedCount().build(),
  );
});

describe('GET /api/admin/dashboard (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const res = await dashboardGET(new NextRequest('http://localhost/api/admin/dashboard'));
    expect(res.status).toBe(401);
  });

  it('reports the action-required snapshot from current data, ignoring date params', async () => {
    const token = await adminToken();
    const buyer = await seedCustomer(new Date('2020-01-01'));
    const p = await seedProduct();
    // A second product for the "healthy" ACTIVE batch — at most one
    // ACTIVE-or-PRE_SALE batch per product (design D2), so the low-stock and
    // healthy ACTIVE batches can't share `p`.
    const pHealthy = await seedProduct();

    await seedOrder({ userId: buyer, status: 'PAYMENT_APPROVED', total: 100, createdAt: new Date('2026-02-10') });
    await seedOrder({ userId: buyer, status: 'PAYMENT_APPROVED', total: 100, createdAt: new Date('2020-01-01') });
    await seedOrder({ userId: buyer, status: 'SEPARATING', total: 50, createdAt: new Date('2026-02-11') });
    await seedOrder({ userId: buyer, status: 'AWAITING_PAYMENT', total: 30, createdAt: new Date('2026-02-12') });

    await seedBatch(p, 'ACTIVE', 3); // low stock
    await seedBatch(pHealthy, 'ACTIVE', 50); // healthy
    await seedBatch(p, 'SOLD_OUT');
    await seedBatch(p, 'DRAFT');

    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Expira já',
      isActive: true,
      isAutomatic: true,
      discountType: 'PERCENTAGE',
      value: '10',
      targetType: 'CART_TOTAL',
      expirationDate: new Date(Date.now() + 3 * 86_400_000),
      updatedAt: new Date(),
    });
    await db.orm.public.Promotion.create({
      id: crypto.randomUUID(),
      name: 'Expira longe',
      isActive: true,
      isAutomatic: true,
      discountType: 'PERCENTAGE',
      value: '10',
      targetType: 'CART_TOTAL',
      expirationDate: new Date(Date.now() + 30 * 86_400_000),
      updatedAt: new Date(),
    });

    const withParams = await call(token, '?from=2019-12-01&to=2019-12-31').then((r) => r.json());
    const noParams = await call(token).then((r) => r.json());

    expect(withParams.actionRequired).toEqual(noParams.actionRequired);
    expect(noParams.actionRequired).toEqual({
      ordersToShip: 2,
      ordersInProduction: 1,
      ordersAwaitingPayment: 1,
      lowStockBatches: 1,
      soldOutBatches: 1,
      draftBatches: 1,
      promotionsExpiringSoon: 1,
    });
  });

  it('defaults to the last 30 days and returns a daily bucket', async () => {
    const token = await adminToken();
    const body = await call(token).then((r) => r.json());
    const from = new Date(body.period.from);
    const to = new Date(body.period.to);
    expect(body.period.bucket).toBe('day');
    const spanDays = Math.floor((to.getTime() - from.getTime()) / 86_400_000);
    expect(spanDays).toBe(30);
  });

  it('rejects from after to and spans over 366 days', async () => {
    const token = await adminToken();
    expect((await call(token, '?from=2026-02-10&to=2026-02-01')).status).toBe(400);
    expect((await call(token, '?from=2024-01-01&to=2025-06-01')).status).toBe(400);
  });

  it('computes period KPIs with revenue excluding AWAITING_PAYMENT', async () => {
    const token = await adminToken();
    const buyer = await seedCustomer(new Date('2026-02-05'));
    const p1 = await seedProduct('P1');
    const p2 = await seedProduct('P2');

    await seedOrder({
      userId: buyer, status: 'SHIPPED', total: 200, createdAt: new Date('2026-02-10'),
      items: [{ productId: p1, quantity: 2, price: 50 }, { productId: p2, quantity: 1, price: 100 }],
    });
    await seedOrder({
      userId: buyer, status: 'DELIVERED', total: 100, createdAt: new Date('2026-02-12'),
      items: [{ productId: p1, quantity: 4, price: 25 }],
    });
    await seedOrder({
      userId: buyer, status: 'AWAITING_PAYMENT', total: 999, createdAt: new Date('2026-02-13'),
      items: [{ productId: p2, quantity: 9, price: 111 }],
    });
    // outside the range
    await seedOrder({ userId: buyer, status: 'SHIPPED', total: 500, createdAt: new Date('2026-03-20') });

    const body = await call(token, '?from=2026-02-01&to=2026-02-28').then((r) => r.json());
    expect(body.kpis.revenue).toBe(300);
    expect(body.kpis.orders).toBe(3);
    expect(body.kpis.averageOrderValue).toBe(150);
    expect(body.kpis.unitsSold).toBe(7);
    expect(body.kpis.newCustomers).toBe(1);
  });

  it('excludes a re-created order from revenue, paid-order count, and top products (the parent already counted)', async () => {
    const token = await adminToken();
    const buyer = await seedCustomer(new Date('2026-02-05'));
    const p1 = await seedProduct('P1');

    await seedOrder({
      userId: buyer, status: 'REPLACED', total: 200, createdAt: new Date('2026-02-10'),
      items: [{ productId: p1, quantity: 2, price: 100 }],
    });
    await seedOrder({
      userId: buyer, status: 'PAYMENT_APPROVED', total: 200, createdAt: new Date('2026-02-10'),
      items: [{ productId: p1, quantity: 2, price: 100 }],
      paidViaRecreation: true,
    });

    const body = await call(token, '?from=2026-02-01&to=2026-02-28').then((r) => r.json());
    // Total order count still counts both rows — only the paid-revenue
    // figures (kpis.revenue/averageOrderValue and the sales-bucket revenue)
    // exclude the re-created one.
    expect(body.kpis.orders).toBe(2);
    expect(body.kpis.revenue).toBe(200);
    expect(body.kpis.averageOrderValue).toBe(200);
    expect(body.charts.sales.reduce((s: number, b: { revenue: number }) => s + b.revenue, 0)).toBe(200);
    expect(body.charts.topProducts[0]).toMatchObject({ units: 2, revenue: 200 });
  });

  it('returns a continuous zero-filled daily sales series', async () => {
    const token = await adminToken();
    const buyer = await seedCustomer(new Date('2026-02-01'));
    await seedOrder({ userId: buyer, status: 'SHIPPED', total: 80, createdAt: new Date('2026-02-02T10:00:00') });
    await seedOrder({ userId: buyer, status: 'SHIPPED', total: 20, createdAt: new Date('2026-02-05T10:00:00') });

    const body = await call(token, '?from=2026-02-01&to=2026-02-07').then((r) => r.json());
    expect(body.charts.sales).toHaveLength(7);
    const zero = body.charts.sales.filter((b: { revenue: number; orders: number }) => b.revenue === 0 && b.orders === 0);
    expect(zero).toHaveLength(5);
    expect(body.charts.sales.reduce((s: number, b: { revenue: number }) => s + b.revenue, 0)).toBe(100);
    expect(body.charts.sales.reduce((s: number, b: { orders: number }) => s + b.orders, 0)).toBe(2);
  });

  it('switches to weekly buckets when the span exceeds 60 days', async () => {
    const token = await adminToken();
    const body = await call(token, '?from=2026-01-01&to=2026-04-15').then((r) => r.json());
    expect(body.period.bucket).toBe('week');
    expect(body.charts.sales.length).toBeGreaterThan(10);
  });

  it('ranks top products by units and caps at 5', async () => {
    const token = await adminToken();
    const buyer = await seedCustomer(new Date('2026-02-01'));
    const products = await Promise.all(
      ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => seedProduct(n)),
    );
    // units: A=6, B=5, C=4, D=3, E=2, F=1
    const units = [6, 5, 4, 3, 2, 1];
    await seedOrder({
      userId: buyer, status: 'SHIPPED', total: 999, createdAt: new Date('2026-02-10'),
      items: products.map((pid, i) => ({ productId: pid, quantity: units[i], price: 10 })),
    });
    // an AWAITING_PAYMENT order must not contribute
    await seedOrder({
      userId: buyer, status: 'AWAITING_PAYMENT', total: 1, createdAt: new Date('2026-02-11'),
      items: [{ productId: products[5], quantity: 50, price: 10 }],
    });

    const body = await call(token, '?from=2026-02-01&to=2026-02-28').then((r) => r.json());
    expect(body.charts.topProducts).toHaveLength(5);
    expect(body.charts.topProducts.map((t: { name: string }) => t.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(body.charts.topProducts[0]).toMatchObject({ units: 6, revenue: 60 });
  });
});
