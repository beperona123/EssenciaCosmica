import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as usersGET } from '@/app/api/admin/users/route';
import { GET as userDetailGET } from '@/app/api/admin/users/[id]/route';

/**
 * `admin-customers`: the list endpoint filters to `role = 'CUSTOMER'`, searches
 * `name`/`email`, orders newest-first, counts, and pages entirely in the
 * database; neither endpoint returns credential material.
 *
 * Contract: `openspec/specs/admin-customers/spec.md`.
 */

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);
const TAG = `acx-${RUN}`;

const createdUserIds: string[] = [];
const createdOrderIds: string[] = [];
const createdAddressIds: string[] = [];

async function adminToken(): Promise<string> {
  const email = `admin-customers-int-${RUN}@test.com`;
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email,
    name: 'Customers Int Admin',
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
  return new NextRequest(url, { headers: { cookie: `adminAccessToken=${token}` } });
}

async function seedCustomer(over: {
  name: string;
  email: string;
  role?: 'CUSTOMER' | 'ADMIN';
  createdAt?: Date;
}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    name: over.name,
    email: over.email,
    passwordHash: await hashPassword(PASSWORD),
    role: over.role ?? 'CUSTOMER',
    createdAt: over.createdAt ?? new Date(),
    updatedAt: over.createdAt ?? new Date(),
  });
  createdUserIds.push(id);
  return id;
}

async function seedOrder(userId: string, createdAt: Date): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Order.create({
    id,
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    createdAt,
    updatedAt: createdAt,
  });
  createdOrderIds.push(id);
  return id;
}

async function seedAddress(userId: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Address.create({
    id,
    userId,
    cep: '01001-000',
    street: 'Rua Teste',
    number: '10',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
  });
  createdAddressIds.push(id);
  return id;
}

afterAll(async () => {
  for (const id of createdOrderIds) await db.orm.public.Order.where({ id }).delete().catch(() => {});
  for (const id of createdAddressIds) await db.orm.public.Address.where({ id }).delete().catch(() => {});
  for (const id of createdUserIds) await db.orm.public.User.where({ id }).delete().catch(() => {});
});

describe('GET /api/admin/users — DB-level customer list', () => {
  it('rejects a non-admin', async () => {
    const res = await usersGET(authedGET('http://localhost/api/admin/users', 'not-a-token'));
    expect(res.status).toBe(403);
  });

  it('caps limit at 100', async () => {
    const token = await adminToken();
    const res = await usersGET(authedGET('http://localhost/api/admin/users?limit=200', token));
    const body = await res.json();
    expect(body.limit).toBe(100);
    expect(body.data.length).toBeLessThanOrEqual(100);
  });

  it('lists only CUSTOMER role — an ADMIN never appears', async () => {
    const token = await adminToken();
    await seedCustomer({ name: `Cliente ${TAG} A`, email: `cust-${TAG}-a@test.com` });
    const adminId = await seedCustomer({
      name: `Gestor ${TAG} Z`,
      email: `admin-${TAG}-z@test.com`,
      role: 'ADMIN',
    });

    const res = await usersGET(
      authedGET(`http://localhost/api/admin/users?q=${TAG}&limit=100`, token),
    );
    const body = await res.json();
    const ids: string[] = body.data.map((u: { id: string }) => u.id);
    const roles: string[] = body.data.map((u: { role: string }) => u.role);

    expect(ids).not.toContain(adminId);
    expect(roles.every((r) => r === 'CUSTOMER')).toBe(true);
  });

  it('searches name or email (case-insensitive) and counts the full match set', async () => {
    const token = await adminToken();
    await seedCustomer({ name: `Ana ${TAG} Souza`, email: `ana-${TAG}@test.com` });
    await seedCustomer({ name: `Bruno ${TAG} Lima`, email: `bruno-${TAG}@test.com` });
    await seedCustomer({ name: `Sem relação ${RUN}`, email: `zzz-${TAG}-match@test.com` });
    await seedCustomer({ name: `Outro ${RUN}`, email: `outro-${RUN}@test.com` });

    const byTag = await (
      await usersGET(authedGET(`http://localhost/api/admin/users?q=${TAG}&limit=100`, token))
    ).json();
    // 3 rows match `acx-<run>` on name OR email; the 4th ("Outro") matches neither.
    expect(byTag.total).toBe(3);

    const byName = await (
      await usersGET(
        authedGET(`http://localhost/api/admin/users?q=${encodeURIComponent(`bruno ${TAG}`)}&limit=100`, token),
      )
    ).json();
    expect(byName.total).toBe(1);
    expect(byName.data[0].name).toBe(`Bruno ${TAG} Lima`);
  });

  it('pages newest-first and reports the full total', async () => {
    const token = await adminToken();
    const base = Date.now();
    await seedCustomer({ name: `Page ${TAG} 1-oldest`, email: `p1-${TAG}@test.com`, createdAt: new Date(base - 4000) });
    await seedCustomer({ name: `Page ${TAG} 2`, email: `p2-${TAG}@test.com`, createdAt: new Date(base - 3000) });
    await seedCustomer({ name: `Page ${TAG} 3`, email: `p3-${TAG}@test.com`, createdAt: new Date(base - 2000) });
    await seedCustomer({ name: `Page ${TAG} 4-newest`, email: `p4-${TAG}@test.com`, createdAt: new Date(base - 1000) });

    const q = `page ${TAG}`;
    const p1 = await (
      await usersGET(authedGET(`http://localhost/api/admin/users?q=${encodeURIComponent(q)}&page=1&limit=2`, token))
    ).json();
    const p2 = await (
      await usersGET(authedGET(`http://localhost/api/admin/users?q=${encodeURIComponent(q)}&page=2&limit=2`, token))
    ).json();

    expect(p1.total).toBe(4);
    expect(p1.data.map((u: { name: string }) => u.name)).toEqual([
      `Page ${TAG} 4-newest`,
      `Page ${TAG} 3`,
    ]);
    expect(p2.data.map((u: { name: string }) => u.name)).toEqual([
      `Page ${TAG} 2`,
      `Page ${TAG} 1-oldest`,
    ]);
  });

  it('enriches each row with that customer\'s order count', async () => {
    const token = await adminToken();
    const withTwo = await seedCustomer({ name: `Comprador ${TAG} dois`, email: `two-${TAG}@test.com` });
    const withNone = await seedCustomer({ name: `Comprador ${TAG} zero`, email: `zero-${TAG}@test.com` });
    await seedOrder(withTwo, new Date());
    await seedOrder(withTwo, new Date());

    const body = await (
      await usersGET(authedGET(`http://localhost/api/admin/users?q=comprador ${TAG}&limit=100`, token))
    ).json();
    const countById = new Map(
      body.data.map((u: { id: string; orderCount: number }) => [u.id, u.orderCount]),
    );
    expect(countById.get(withTwo)).toBe(2);
    expect(countById.get(withNone)).toBe(0);
  });

  it('never returns credential material', async () => {
    const token = await adminToken();
    await seedCustomer({ name: `Shape ${TAG}`, email: `shape-${TAG}@test.com` });
    const body = await (
      await usersGET(authedGET(`http://localhost/api/admin/users?q=shape ${TAG}&limit=100`, token))
    ).json();
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    for (const row of body.data) {
      expect(row).not.toHaveProperty('passwordHash');
      expect(row).not.toHaveProperty('password');
      expect(row).not.toHaveProperty('sessions');
    }
  });
});

describe('GET /api/admin/users/[id] — customer detail', () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  it('includes addresses and orders newest-first', async () => {
    const token = await adminToken();
    const customerId = await seedCustomer({ name: `Detalhe ${TAG}`, email: `detail-${TAG}@test.com` });
    await seedAddress(customerId);
    const older = await seedOrder(customerId, new Date(Date.now() - 10_000));
    const newer = await seedOrder(customerId, new Date());

    const res = await userDetailGET(
      authedGET(`http://localhost/api/admin/users/${customerId}`, token),
      params(customerId),
    );
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.addresses.length).toBe(1);
    expect(data.orders.map((o: { id: string }) => o.id)).toEqual([newer, older]);
    expect(data).not.toHaveProperty('passwordHash');
  });

  it('404s for an unknown id', async () => {
    const token = await adminToken();
    const res = await userDetailGET(
      authedGET('http://localhost/api/admin/users/does-not-exist', token),
      params('does-not-exist'),
    );
    expect(res.status).toBe(404);
  });

  it('404s for an ADMIN id (not a customer)', async () => {
    const token = await adminToken();
    const adminId = await seedCustomer({
      name: `Detalhe admin ${TAG}`,
      email: `detail-admin-${TAG}@test.com`,
      role: 'ADMIN',
    });
    const res = await userDetailGET(
      authedGET(`http://localhost/api/admin/users/${adminId}`, token),
      params(adminId),
    );
    expect(res.status).toBe(404);
  });
});
