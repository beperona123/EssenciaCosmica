import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { PIX_EXPIRY_CANCELLATION_REASON } from '@/lib/constants/order-status';
import { GET as orderGET } from '@/app/api/orders/[id]/route';
import { GET as ordersGET } from '@/app/api/orders/route';
import { GET as adminOrderGET } from '@/app/api/admin/orders/[id]/route';
import { GET as adminOrdersGET } from '@/app/api/admin/orders/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const PAST = new Date(Date.now() - 60_000).toISOString();

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

/** Mocks AbacatePay's `GET /transparents/check` for every call in a test. */
function mockCheckCharge(status: string): void {
  global.fetch = (async () => ({
    ok: true,
    json: async () => ({ success: true, error: null, data: { id: 'charge-1', status, expiresAt: PAST } }),
  } as Response)) as typeof fetch;
}

function mockCheckChargeNetworkError(): void {
  global.fetch = (async () => {
    throw new Error('network down');
  }) as typeof fetch;
}

async function customer(): Promise<{ userId: string; token: string }> {
  const email = `buyer-pixexp-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  return { userId: user.id, token: accessToken };
}

async function adminToken(): Promise<string> {
  const email = `admin-pixexp-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Admin Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedExpiredOrder(userId: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Order.create({
    id,
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '10',
    discount: '0',
    total: '110',
    pixChargeId: 'charge-1',
    paymentExpiresAt: PAST,
    updatedAt: new Date(),
  });
  await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId: id, status: 'AWAITING_PAYMENT' });
  return id;
}

function getOrder(token: string, orderId: string) {
  return orderGET(
    new NextRequest(`http://localhost/api/orders/${orderId}`, {
      headers: { cookie: `accessToken=${token}` },
    }),
    { params: Promise.resolve({ id: orderId }) },
  );
}

function listOrders(token: string) {
  return ordersGET(
    new NextRequest('http://localhost/api/orders', {
      headers: { cookie: `accessToken=${token}` },
    }),
  );
}

function getAdminOrder(token: string, orderId: string) {
  return adminOrderGET(
    new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
      headers: { cookie: `adminAccessToken=${token}` },
    }),
    { params: Promise.resolve({ id: orderId }) },
  );
}

function listAdminOrders(token: string) {
  return adminOrdersGET(
    new NextRequest('http://localhost/api/admin/orders', {
      headers: { cookie: `adminAccessToken=${token}` },
    }),
  );
}

describe('PIX expiry reconciliation on authoritative reads (DB integration)', () => {
  it('GET /api/orders/[id] cancels an expired unpaid order and returns stock', async () => {
    const { userId, token } = await customer();
    const orderId = await seedExpiredOrder(userId);
    const product = await db.orm.public.Product.create({
      id: crypto.randomUUID(),
      slug: `slug-${crypto.randomUUID()}`,
      categoryId: await testCategoryId('Óleo'),
      tarotCard: 'A Estrela',
      name: 'Óleo Teste',
      description: 'desc',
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
      price: '50',
      stock: 100,
      updatedAt: new Date(),
    });
    const batch = await db.orm.public.Batch.create({
      id: crypto.randomUUID(),
      productId: product.id,
      status: 'ACTIVE',
      totalQuantity: 10,
      availableQuantity: 5,
      regularPrice: '50',
    });
    await db.orm.public.OrderItem.create({
      id: crypto.randomUUID(),
      orderId,
      productId: product.id,
      quantity: 2,
      price: '50',
      batchId: batch.id,
    });

    mockCheckCharge('EXPIRED');
    const res = await getOrder(token, orderId);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('CANCELLED');
    expect(body.data.cancellationReason).toBe(PIX_EXPIRY_CANCELLATION_REASON);

    const refreshedBatch = await db.orm.public.Batch.where({ id: batch.id }).first();
    expect(refreshedBatch?.availableQuantity).toBe(7);
  });

  it('GET /api/orders/[id] confirms an expired order the provider reports paid', async () => {
    const { userId, token } = await customer();
    const orderId = await seedExpiredOrder(userId);

    mockCheckCharge('PAID');
    const res = await getOrder(token, orderId);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('PAYMENT_APPROVED');
  });

  it('GET /api/orders/[id] leaves the order unchanged when the provider errors, and still 200s', async () => {
    const { userId, token } = await customer();
    const orderId = await seedExpiredOrder(userId);

    mockCheckChargeNetworkError();
    const res = await getOrder(token, orderId);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('AWAITING_PAYMENT');
  });

  it('GET /api/orders reconciles every expired order on the page', async () => {
    const { userId, token } = await customer();
    const orderId1 = await seedExpiredOrder(userId);
    const orderId2 = await seedExpiredOrder(userId);

    mockCheckCharge('EXPIRED');
    const res = await listOrders(token);
    expect(res.status).toBe(200);
    const body = await res.json();
    const statuses = new Map(
      (body.data as { id: string; status: string }[]).map((o) => [o.id, o.status]),
    );
    expect(statuses.get(orderId1)).toBe('CANCELLED');
    expect(statuses.get(orderId2)).toBe('CANCELLED');
  });

  it('GET /api/admin/orders/[id] reconciles the order the same way', async () => {
    const { userId } = await customer();
    const orderId = await seedExpiredOrder(userId);
    const token = await adminToken();

    mockCheckCharge('EXPIRED');
    const res = await getAdminOrder(token, orderId);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('CANCELLED');
  });

  it('GET /api/admin/orders reconciles every expired order on the page', async () => {
    const { userId } = await customer();
    const orderId = await seedExpiredOrder(userId);
    const token = await adminToken();

    mockCheckCharge('PAID');
    const res = await listAdminOrders(token);
    expect(res.status).toBe(200);
    const body = await res.json();
    const found = (body.data as { id: string; status: string }[]).find((o) => o.id === orderId);
    expect(found?.status).toBe('PAYMENT_APPROVED');
  });
});
