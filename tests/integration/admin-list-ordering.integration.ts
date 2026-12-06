import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as productsGET } from '@/app/api/admin/products/route';
import { GET as batchesGET } from '@/app/api/admin/batches/route';
import { GET as promotionsGET } from '@/app/api/admin/promotions/route';
import { GET as usersGET } from '@/app/api/admin/users/route';
import { GET as ordersGET } from '@/app/api/admin/orders/route';
import { testCategoryId } from './fixtures/category';

/**
 * list-pagination: every admin list endpoint returns rows in an explicit,
 * deterministic order (newest first) rather than whatever order the
 * database happens to hand back. See design.md Decision 1.
 */

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const OLDER = new Date(Date.now() - 60_000);
const NEWER = new Date();
const RUN = crypto.randomUUID().slice(0, 8);

/** The nine descriptive fields mandatory on every product (design D1). */
const DESCRIPTIVE_FIELDS = {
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
};

const productIds: string[] = [];
const batchIds: string[] = [];
const promotionIds: string[] = [];
const userIds: string[] = [];
const orderIds: string[] = [];

async function adminToken(): Promise<string> {
  const email = `admin-list-order-${RUN}@test.com`;
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email,
    name: 'List Order Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  userIds.push(id);
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function authedRequest(url: string, token: string) {
  return new NextRequest(url, { headers: { cookie: `adminAccessToken=${token}` } });
}

afterAll(async () => {
  for (const id of orderIds) await db.orm.public.Order.where({ id }).delete().catch(() => {});
  for (const id of batchIds) await db.orm.public.Batch.where({ id }).delete().catch(() => {});
  for (const id of promotionIds) await db.orm.public.Promotion.where({ id }).delete().catch(() => {});
  for (const id of productIds) await db.orm.public.Product.where({ id }).delete().catch(() => {});
  for (const id of userIds) await db.orm.public.User.where({ id }).delete().catch(() => {});
});

describe('Admin list endpoints order newest first (DB integration)', () => {
  it('GET /api/admin/products', async () => {
    const token = await adminToken();
    const older = crypto.randomUUID();
    const newer = crypto.randomUUID();
    productIds.push(older, newer);
    await db.orm.public.Product.create({
      id: older, name: `Older ${RUN}`, categoryId: await testCategoryId('Óleo'), tarotCard: 'A Estrela', ...DESCRIPTIVE_FIELDS,
      slug: `slug-${older}`,
      description: 'x', price: 0, stock: 0, createdAt: OLDER, updatedAt: OLDER,
    });
    await db.orm.public.Product.create({
      id: newer, name: `Newer ${RUN}`, categoryId: await testCategoryId('Óleo'), tarotCard: 'A Estrela', ...DESCRIPTIVE_FIELDS,
      slug: `slug-${newer}`,
      description: 'x', price: 0, stock: 0, createdAt: NEWER, updatedAt: NEWER,
    });

    // Catalog rows outlive the per-test cleanup, so filter to this run's two products: with the
    // suite fast, more than 100 other products can be newer than OLDER (test-integration-parallel-isolation).
    const res = await productsGET(authedRequest(`http://localhost/api/admin/products?limit=100&q=${RUN}`, token));
    const { data } = await res.json();
    const ids = (data as { id: string }[]).map((p) => p.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
  });

  it('GET /api/admin/batches', async () => {
    const token = await adminToken();
    const productId = crypto.randomUUID();
    productIds.push(productId);
    await db.orm.public.Product.create({
      id: productId, name: `Batch Product ${RUN}`, categoryId: await testCategoryId('Óleo'), tarotCard: 'A Estrela', ...DESCRIPTIVE_FIELDS,
      slug: `slug-${productId}`,
      description: 'x', price: 0, stock: 0, updatedAt: new Date(),
    });
    const older = crypto.randomUUID();
    const newer = crypto.randomUUID();
    batchIds.push(older, newer);
    await db.orm.public.Batch.create({
      id: older, productId, totalQuantity: 1, availableQuantity: 1,
      regularPrice: '10', status: 'DRAFT', createdAt: OLDER,
    });
    await db.orm.public.Batch.create({
      id: newer, productId, totalQuantity: 1, availableQuantity: 1,
      regularPrice: '10', status: 'DRAFT', createdAt: NEWER,
    });

    const res = await batchesGET(authedRequest(`http://localhost/api/admin/batches?limit=100&productId=${productId}`, token));
    const { data } = await res.json();
    const ids = (data as { id: string }[]).map((b) => b.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
  });

  it('GET /api/admin/promotions', async () => {
    const token = await adminToken();
    const older = crypto.randomUUID();
    const newer = crypto.randomUUID();
    promotionIds.push(older, newer);
    await db.orm.public.Promotion.create({
      id: older, name: `Older Promo ${RUN}`, code: `OLD${RUN.toUpperCase()}`,
      isAutomatic: false, discountType: 'PERCENTAGE', value: '10', targetType: 'CART_TOTAL',
      stackable: true, isActive: true, createdAt: OLDER, updatedAt: OLDER,
    });
    await db.orm.public.Promotion.create({
      id: newer, name: `Newer Promo ${RUN}`, code: `NEW${RUN.toUpperCase()}`,
      isAutomatic: false, discountType: 'PERCENTAGE', value: '10', targetType: 'CART_TOTAL',
      stackable: true, isActive: true, createdAt: NEWER, updatedAt: NEWER,
    });

    const res = await promotionsGET(authedRequest('http://localhost/api/admin/promotions?limit=100', token));
    const { data } = await res.json();
    const ids = (data as { id: string }[]).map((p) => p.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
  });

  it('GET /api/admin/users', async () => {
    const token = await adminToken();
    const older = crypto.randomUUID();
    const newer = crypto.randomUUID();
    userIds.push(older, newer);
    await db.orm.public.User.create({
      id: older, email: `older-${RUN}@test.com`, name: `Older Customer ${RUN}`,
      passwordHash: await hashPassword(PASSWORD), role: 'CUSTOMER', createdAt: OLDER, updatedAt: OLDER,
    });
    await db.orm.public.User.create({
      id: newer, email: `newer-${RUN}@test.com`, name: `Newer Customer ${RUN}`,
      passwordHash: await hashPassword(PASSWORD), role: 'CUSTOMER', createdAt: NEWER, updatedAt: NEWER,
    });

    const res = await usersGET(authedRequest(`http://localhost/api/admin/users?limit=100&q=${RUN}`, token));
    const { data } = await res.json();
    const ids = (data as { id: string }[]).map((u) => u.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
  });

  it('GET /api/admin/orders', async () => {
    const token = await adminToken();
    const customerId = crypto.randomUUID();
    userIds.push(customerId);
    await db.orm.public.User.create({
      id: customerId, email: `list-order-cust-${RUN}@test.com`, name: 'Cliente',
      passwordHash: await hashPassword(PASSWORD), role: 'CUSTOMER', updatedAt: new Date(),
    });
    const older = crypto.randomUUID();
    const newer = crypto.randomUUID();
    orderIds.push(older, newer);
    const orderBase = {
      userId: customerId, status: 'AWAITING_PAYMENT' as const, subtotal: '100', shipping: '0', discount: '0', total: '100'
    };
    await db.orm.public.Order.create({ id: older, ...orderBase, createdAt: OLDER, updatedAt: OLDER });
    await db.orm.public.Order.create({ id: newer, ...orderBase, createdAt: NEWER, updatedAt: NEWER });

    const res = await ordersGET(authedRequest('http://localhost/api/admin/orders?limit=100', token));
    const { data } = await res.json();
    const ids = (data as { id: string }[]).map((o) => o.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
  });
});
