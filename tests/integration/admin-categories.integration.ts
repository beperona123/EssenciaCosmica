import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as categoriesGET, POST as categoriesPOST } from '@/app/api/admin/categories/route';
import * as categoryItemRoute from '@/app/api/admin/categories/[id]/route';
import { deactivateAllCategories } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-categories-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Categories Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

/** Category names must be globally unique and rows persist across tests. */
const RUN_TAG = () => crypto.randomUUID().slice(0, 8);
const uniqueName = (label: string) => `${label} ${RUN_TAG()}`;

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function create(token: string | null, body: unknown) {
  return Promise.resolve(
    categoriesPOST(
      new NextRequest('http://localhost/api/admin/categories', {
        method: 'POST',
        headers: {
          ...(token ? { cookie: `adminAccessToken=${token}` } : {}),
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    ),
  );
}

function list(token: string | null) {
  return Promise.resolve(
    categoriesGET(
      new NextRequest('http://localhost/api/admin/categories', {
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
      }),
    ),
  );
}

function patch(token: string | null, id: string, body: unknown) {
  return Promise.resolve(
    categoryItemRoute.PATCH(
      new NextRequest(`http://localhost/api/admin/categories/${id}`, {
        method: 'PATCH',
        headers: {
          ...(token ? { cookie: `adminAccessToken=${token}` } : {}),
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
      params(id),
    ),
  );
}

describe('GET/POST /api/admin/categories (DB integration)', () => {
  it('creates an active category that then appears in the list', async () => {
    const token = await adminToken();
    const name = uniqueName('Óleo');

    const res = await create(token, { name });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data).toEqual(expect.objectContaining({ name, isActive: true, sortOrder: 0 }));

    const { data: all } = await list(token).then((r) => r.json());
    expect((all as { id: string }[]).some((c) => c.id === data.id)).toBe(true);
  });

  it('lists inactive categories too, so an admin can reactivate one', async () => {
    const token = await adminToken();
    const { data: keep } = await create(token, { name: uniqueName('Blend') }).then((r) => r.json());
    const { data: retired } = await create(token, { name: uniqueName('Kit') }).then((r) => r.json());
    expect((await patch(token, retired.id, { isActive: false })).status).toBe(200);

    const { data: all } = await list(token).then((r) => r.json());
    const ids = (all as { id: string }[]).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining([keep.id, retired.id]));
  });

  it('narrows to active categories with ?active=true', async () => {
    const token = await adminToken();
    const { data: keep } = await create(token, { name: uniqueName('Ativa') }).then((r) => r.json());
    const { data: retired } = await create(token, { name: uniqueName('Inativa') }).then((r) => r.json());
    await patch(token, retired.id, { isActive: false });

    const res = await categoriesGET(
      new NextRequest('http://localhost/api/admin/categories?active=true', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    const ids = ((await res.json()).data as { id: string }[]).map((c) => c.id);
    expect(ids).toContain(keep.id);
    expect(ids).not.toContain(retired.id);
  });

  it('rejects a duplicate name with 409', async () => {
    const token = await adminToken();
    const name = uniqueName('Essência');
    expect((await create(token, { name })).status).toBe(201);

    const res = await create(token, { name });
    expect(res.status).toBe(409);
    expect(await db.orm.public.Category.where({ name }).all()).toHaveLength(1);
  });

  it('answers concurrent same-name creates with exactly one 201 and one 409 (never a 500)', async () => {
    const token = await adminToken();
    const name = uniqueName('Corrida');

    const statuses = (await Promise.all([create(token, { name }), create(token, { name })])).map((r) => r.status);

    expect(statuses.sort()).toEqual([201, 409]);
    expect(await db.orm.public.Category.where({ name }).all()).toHaveLength(1);
  });

  it('rejects a name with characters the PIX charge description cannot carry', async () => {
    const token = await adminToken();
    // The category name is embedded in the AbacatePay PIX description, which
    // only accepts letters, digits, spaces and , . - ( ).
    expect((await create(token, { name: `Kits & Presentes ${RUN_TAG()}` })).status).toBe(400);
    expect((await create(token, { name: `Óleo/Blend ${RUN_TAG()}` })).status).toBe(400);
    expect((await create(token, { name: `Óleos (Linha Lua), 2026 - ${RUN_TAG()}` })).status).toBe(201);
  });

  it('rejects an empty name with 400', async () => {
    const token = await adminToken();
    expect((await create(token, { name: '   ' })).status).toBe(400);
  });

  it('requires an admin (requireAdmin) on both GET and POST', async () => {
    expect((await list(null)).status).toBe(403);
    expect((await create(null, { name: uniqueName('Anon') })).status).toBe(403);
  });
});

describe('PATCH /api/admin/categories/[id] (DB integration)', () => {
  it('renames a category and updates its sort order', async () => {
    const token = await adminToken();
    const { data } = await create(token, { name: uniqueName('Sérum') }).then((r) => r.json());
    const newName = uniqueName('Sérum Facial');

    const res = await patch(token, data.id, { name: newName, sortOrder: 5 });
    expect(res.status).toBe(200);

    const row = await db.orm.public.Category.where({ id: data.id }).first();
    expect(row).toEqual(expect.objectContaining({ name: newName, sortOrder: 5 }));
  });

  it('deactivates a category while another category stays active', async () => {
    const token = await adminToken();
    await deactivateAllCategories();
    const { data: a } = await create(token, { name: uniqueName('A') }).then((r) => r.json());
    await create(token, { name: uniqueName('B') });

    const res = await patch(token, a.id, { isActive: false });
    expect(res.status).toBe(200);
    expect((await db.orm.public.Category.where({ id: a.id }).first())?.isActive).toBe(false);
  });

  it('rejects deactivating the only active category with 409 and leaves it active', async () => {
    const token = await adminToken();
    await deactivateAllCategories();
    const { data: only } = await create(token, { name: uniqueName('Única') }).then((r) => r.json());

    const res = await patch(token, only.id, { isActive: false });
    expect(res.status).toBe(409);
    expect((await db.orm.public.Category.where({ id: only.id }).first())?.isActive).toBe(true);
  });

  it('never lets two concurrent deactivations leave zero active categories', async () => {
    const token = await adminToken();
    await deactivateAllCategories();
    const { data: a } = await create(token, { name: uniqueName('Par A') }).then((r) => r.json());
    const { data: b } = await create(token, { name: uniqueName('Par B') }).then((r) => r.json());

    const statuses = (
      await Promise.all([patch(token, a.id, { isActive: false }), patch(token, b.id, { isActive: false })])
    ).map((r) => r.status);

    expect(statuses.sort()).toEqual([200, 409]);
    expect(await db.orm.public.Category.where({ isActive: true }).all()).toHaveLength(1);
  });

  it('rejects renaming onto an existing name with 409', async () => {
    const token = await adminToken();
    const taken = uniqueName('Tomado');
    await create(token, { name: taken });
    const { data: other } = await create(token, { name: uniqueName('Outro') }).then((r) => r.json());

    expect((await patch(token, other.id, { name: taken })).status).toBe(409);
  });

  it('returns 404 for an unknown id', async () => {
    const token = await adminToken();
    expect((await patch(token, crypto.randomUUID(), { sortOrder: 1 })).status).toBe(404);
  });

  it('requires an admin (requireAdmin)', async () => {
    const token = await adminToken();
    const { data } = await create(token, { name: uniqueName('Protegida') }).then((r) => r.json());
    expect((await patch(null, data.id, { isActive: false })).status).toBe(403);
  });

  it('exposes no DELETE handler (retire via isActive instead)', () => {
    expect('DELETE' in categoryItemRoute).toBe(false);
  });
});
