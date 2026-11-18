import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as packagingGET, POST as packagingPOST } from '@/app/api/admin/packaging/route';
import * as packagingItemRoute from '@/app/api/admin/packaging/[id]/route';
import { GET as packagingItemGET, PATCH as packagingItemPATCH } from '@/app/api/admin/packaging/[id]/route';
import { POST as overridePOST } from '@/app/api/admin/packaging/[id]/overrides/route';
import { PATCH as overridePATCH, DELETE as overrideDELETE } from '@/app/api/admin/packaging/[id]/overrides/[overrideId]/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-packaging-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Packaging Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: `Produto Teste ${id.slice(0, 8)}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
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
    price: 0,
    stock: 0,
    updatedAt: new Date(),
  });
  return id;
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function overrideParams(id: string, overrideId: string) {
  return { params: Promise.resolve({ id, overrideId }) };
}

function create(token: string, body: unknown) {
  return Promise.resolve(
    packagingPOST(
      new NextRequest('http://localhost/api/admin/packaging', {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

function createNoAuth(body: unknown) {
  return Promise.resolve(
    packagingPOST(
      new NextRequest('http://localhost/api/admin/packaging', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

function list(token: string) {
  return Promise.resolve(
    packagingGET(
      new NextRequest('http://localhost/api/admin/packaging', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    ),
  );
}

function read(token: string, id: string) {
  return Promise.resolve(
    packagingItemGET(
      new NextRequest(`http://localhost/api/admin/packaging/${id}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      params(id),
    ),
  );
}

function patch(token: string, id: string, body: unknown) {
  return Promise.resolve(
    packagingItemPATCH(
      new NextRequest(`http://localhost/api/admin/packaging/${id}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      params(id),
    ),
  );
}

function createOverride(token: string, id: string, body: unknown) {
  return Promise.resolve(
    overridePOST(
      new NextRequest(`http://localhost/api/admin/packaging/${id}/overrides`, {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      params(id),
    ),
  );
}

function patchOverride(token: string, id: string, overrideId: string, body: unknown) {
  return Promise.resolve(
    overridePATCH(
      new NextRequest(`http://localhost/api/admin/packaging/${id}/overrides/${overrideId}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      overrideParams(id, overrideId),
    ),
  );
}

function deleteOverride(token: string, id: string, overrideId: string) {
  return Promise.resolve(
    overrideDELETE(
      new NextRequest(`http://localhost/api/admin/packaging/${id}/overrides/${overrideId}`, {
        method: 'DELETE',
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      overrideParams(id, overrideId),
    ),
  );
}

const baseBox = {
  name: 'Caixa Padrão',
  innerHeightMm: 100,
  innerWidthMm: 150,
  innerLengthMm: 200,
  maxWeightGrams: 5000,
};

describe('POST /api/admin/packaging — create (DB integration)', () => {
  it('creates a box from valid dimensions and it appears in the list', async () => {
    const token = await adminToken();
    const res = await create(token, baseBox);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.name).toBe(baseBox.name);
    expect(data.isActive).toBe(true);
    expect(data.emptyWeightGrams).toBe(0);

    const { data: list1 } = await list(token).then((r) => r.json());
    expect((list1 as { id: string }[]).some((b) => b.id === data.id)).toBe(true);
  });

  it('rejects a non-positive inner dimension', async () => {
    const token = await adminToken();
    const res = await create(token, { ...baseBox, innerHeightMm: 0 });
    expect(res.status).toBe(400);
  });

  it('rejects a non-positive max weight', async () => {
    const token = await adminToken();
    const res = await create(token, { ...baseBox, maxWeightGrams: -1 });
    expect(res.status).toBe(400);
  });

  it('rejects an unauthenticated / non-admin request', async () => {
    const res = await createNoAuth(baseBox);
    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/admin/packaging/[id] — retire via isActive (DB integration)', () => {
  it('toggles isActive off and the box remains listed (excluded from packing elsewhere, not hidden here)', async () => {
    const token = await adminToken();
    const created = await create(token, baseBox).then((r) => r.json());

    const res = await patch(token, created.data.id, { isActive: false });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.isActive).toBe(false);

    const { data: listData } = await list(token).then((r) => r.json());
    const found = (listData as { id: string; isActive: boolean }[]).find((b) => b.id === created.data.id);
    expect(found).toBeDefined();
    expect(found!.isActive).toBe(false);
  });
});

describe('PATCH /api/admin/packaging/[id] — editing a placeholder clears the flag (DB integration)', () => {
  it('clears isPlaceholder on a successful PATCH to a placeholder row', async () => {
    const token = await adminToken();
    const id = crypto.randomUUID();
    await db.orm.public.PackagingOption.create({
      id,
      ...baseBox,
      isPlaceholder: true,
      updatedAt: new Date(),
    });

    const res = await patch(token, id, { name: 'Caixa Real' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.isPlaceholder).toBe(false);

    const { data: reread } = await read(token, id).then((r) => r.json());
    expect(reread.isPlaceholder).toBe(false);
  });

  it('leaves isPlaceholder false on a non-placeholder row after PATCH', async () => {
    const token = await adminToken();
    const created = await create(token, baseBox).then((r) => r.json());

    const res = await patch(token, created.data.id, { name: 'Caixa Renomeada' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.isPlaceholder).toBe(false);
  });
});

describe('GET /api/admin/packaging — no hard delete (DB integration)', () => {
  it('has no DELETE handler on the item route', () => {
    expect((packagingItemRoute as Record<string, unknown>).DELETE).toBeUndefined();
  });
});

describe('Packaging product overrides (DB integration)', () => {
  it('creates an override, then rejects a duplicate (box, product) pair with 409', async () => {
    const token = await adminToken();
    const box = await create(token, baseBox).then((r) => r.json());
    const productId = await seedProduct();

    const first = await createOverride(token, box.data.id, { productId, fits: false });
    expect(first.status).toBe(201);

    const dup = await createOverride(token, box.data.id, { productId, fits: true });
    expect(dup.status).toBe(409);
  });

  it('updates an override\'s fits/maxQuantity', async () => {
    const token = await adminToken();
    const box = await create(token, baseBox).then((r) => r.json());
    const productId = await seedProduct();
    const created = await createOverride(token, box.data.id, { productId, fits: true, maxQuantity: 6 }).then((r) => r.json());

    const res = await patchOverride(token, box.data.id, created.data.id, { maxQuantity: 3 });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.maxQuantity).toBe(3);
    expect(data.fits).toBe(true);
  });

  it('removes ("deactivates") an override', async () => {
    const token = await adminToken();
    const box = await create(token, baseBox).then((r) => r.json());
    const productId = await seedProduct();
    const created = await createOverride(token, box.data.id, { productId, fits: false }).then((r) => r.json());

    const res = await deleteOverride(token, box.data.id, created.data.id);
    expect(res.status).toBe(200);

    const { data: reread } = await read(token, box.data.id).then((r) => r.json());
    const overrides = (reread.productOverrides ?? []) as { id: string }[];
    expect(overrides.some((o) => o.id === created.data.id)).toBe(false);
  });
});
