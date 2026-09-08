import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as productsGET, POST as productsPOST } from '@/app/api/admin/products/route';

/**
 * `admin-products`: the list endpoint filters (`q` on name/category) and pages
 * (`LIMIT`/`OFFSET`, capped at 100) in the database, newest first.
 *
 * Contract: `openspec/specs/admin-products/spec.md`.
 */

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);
const TAG = `apx-${RUN}`;

const createdProductIds: string[] = [];
const createdUserIds: string[] = [];

async function adminToken(): Promise<string> {
  const email = `admin-products-int-${RUN}@test.com`;
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email,
    name: 'Products Int Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  createdUserIds.push(id);
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function authedGET(url: string, token: string) {
  return new NextRequest(url, { headers: { cookie: `accessToken=${token}` } });
}

async function seedProduct(over: {
  name: string;
  category?: string;
  createdAt?: Date;
}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    name: over.name,
    category: over.category ?? 'Óleo',
    tarotCard: 'A Estrela',
    description: 'seed',
    price: 0,
    stock: 0,
    createdAt: over.createdAt ?? new Date(),
    updatedAt: new Date(),
  });
  createdProductIds.push(id);
  return id;
}

afterAll(async () => {
  for (const id of createdProductIds) {
    await db.orm.public.Product.where({ id }).delete().catch(() => {});
  }
  for (const id of createdUserIds) {
    await db.orm.public.User.where({ id }).delete().catch(() => {});
  }
});

describe('GET /api/admin/products — DB-level filter + pagination', () => {
  it('rejects a non-admin', async () => {
    const res = await productsGET(authedGET('http://localhost/api/admin/products', 'not-a-token'));
    expect(res.status).toBe(403);
  });

  it('caps limit at 100', async () => {
    const token = await adminToken();
    const res = await productsGET(
      authedGET('http://localhost/api/admin/products?limit=200', token),
    );
    const body = await res.json();
    expect(body.limit).toBe(100);
    expect(body.data.length).toBeLessThanOrEqual(100);
  });

  it('filters by a name substring (case-insensitive) and counts the full match set', async () => {
    const token = await adminToken();
    await seedProduct({ name: `Vela ${TAG} Alpha` });
    await seedProduct({ name: `Vela ${TAG} Beta` });
    await seedProduct({ name: `Vela ${TAG} Gamma` });
    await seedProduct({ name: `Incenso outro ${RUN}` });

    const res = await productsGET(
      authedGET(`http://localhost/api/admin/products?q=${TAG.toUpperCase()}&limit=100`, token),
    );
    const body = await res.json();
    expect(body.total).toBe(3);
    expect(body.data.map((p: { name: string }) => p.name).sort()).toEqual([
      `Vela ${TAG} Alpha`,
      `Vela ${TAG} Beta`,
      `Vela ${TAG} Gamma`,
    ]);
  });

  it('filters by category', async () => {
    const token = await adminToken();
    await seedProduct({ name: `Kit ${TAG} one`, category: 'Kit' });
    await seedProduct({ name: `Kit ${TAG} two`, category: 'Kit' });

    const res = await productsGET(
      authedGET('http://localhost/api/admin/products?q=Kit&limit=100', token),
    );
    const body = await res.json();
    expect(body.data.length).toBeGreaterThanOrEqual(2);
    expect(body.data.every((p: { category: string }) => p.category === 'Kit')).toBe(true);
  });

  it('pages through the filtered set newest-first without loading every row', async () => {
    const token = await adminToken();
    const base = Date.now();
    // Older -> newer so newest-first ordering is deterministic.
    await seedProduct({ name: `Page ${TAG} 1-oldest`, createdAt: new Date(base - 4000) });
    await seedProduct({ name: `Page ${TAG} 2`, createdAt: new Date(base - 3000) });
    await seedProduct({ name: `Page ${TAG} 3`, createdAt: new Date(base - 2000) });
    await seedProduct({ name: `Page ${TAG} 4-newest`, createdAt: new Date(base - 1000) });

    const q = `Page ${TAG}`;
    const p1 = await (
      await productsGET(authedGET(`http://localhost/api/admin/products?q=${encodeURIComponent(q)}&page=1&limit=2`, token))
    ).json();
    const p2 = await (
      await productsGET(authedGET(`http://localhost/api/admin/products?q=${encodeURIComponent(q)}&page=2&limit=2`, token))
    ).json();

    expect(p1.total).toBe(4);
    expect(p1.data.map((p: { name: string }) => p.name)).toEqual([
      `Page ${TAG} 4-newest`,
      `Page ${TAG} 3`,
    ]);
    expect(p2.data.map((p: { name: string }) => p.name)).toEqual([
      `Page ${TAG} 2`,
      `Page ${TAG} 1-oldest`,
    ]);
  });

  it('returns everything when q is absent', async () => {
    const token = await adminToken();
    await seedProduct({ name: `NoFilter ${TAG} x` });
    const res = await productsGET(authedGET('http://localhost/api/admin/products?limit=100', token));
    const body = await res.json();
    expect(body.data.some((p: { name: string }) => p.name === `NoFilter ${TAG} x`)).toBe(true);
  });
});

describe('POST /api/admin/products — category enum', () => {
  it('rejects a category outside the fixed list with 400', async () => {
    const token = await adminToken();
    const req = new NextRequest('http://localhost/api/admin/products', {
      method: 'POST',
      headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: `Bad cat ${TAG}`,
        category: 'Xampu',
        tarotCard: 'A Lua',
        description: 'x',
      }),
    });
    const res = await productsPOST(req);
    expect(res.status).toBe(400);
  });

  it('creates with price/stock defaulted to 0', async () => {
    const token = await adminToken();
    const req = new NextRequest('http://localhost/api/admin/products', {
      method: 'POST',
      headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: `Good ${TAG}`,
        category: 'Blend',
        tarotCard: 'O Sol',
        description: 'ok',
        price: 999,
        stock: 50,
      }),
    });
    const res = await productsPOST(req);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    createdProductIds.push(data.id);
    expect(Number(data.price)).toBe(0);
    expect(data.stock).toBe(0);
  });
});
