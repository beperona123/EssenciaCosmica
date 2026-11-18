import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as productsGET, POST as productsPOST } from '@/app/api/admin/products/route';
import { PATCH as productPATCH, DELETE as productDELETE } from '@/app/api/admin/products/[id]/route';
import { testCategoryId } from './fixtures/category';

/** A valid physical + fiscal group for a create payload. */
const validPhysicalFiscal = {
  weightGrams: 150,
  heightMm: 110,
  widthMm: 60,
  lengthMm: 60,
  ncm: '33030010',
  cfop: '5102',
  originCode: 0,
  unidadeComercial: 'UN',
};

/**
 * The nine descriptive fields mandatory on every product from
 * `product-content-completeness` onward (design D1) — real, non-empty
 * content for every one.
 */
const validDescriptive = {
  ingredients: 'Óleo essencial de lavanda, óleo de coco fracionado, essência de sândalo.',
  volume: '30ml',
  netWeight: '50g',
  ritualGuidance: 'Aplique algumas gotas nos pulsos antes de dormir.',
  aromaNotesJson: [
    { name: 'Lavanda', description: 'Calmante e relaxante.' },
    { name: 'Sândalo', description: 'Amadeirado e envolvente.' },
  ],
  ritualPrePhrase: 'Antes de aplicar,',
  ritualPhrase: 'respire fundo e sinta.',
  ritualComplementaryText: 'Que a intenção se manifeste.',
  precautions: 'Evite contato com os olhos. Mantenha fora do alcance de crianças.',
  compositionInci: 'Lavandula angustifolia oil, Cocos nucifera oil, Santalum album oil',
};

const DESCRIPTIVE_REQUIRED_TEXT_FIELDS = [
  'ingredients',
  'volume',
  'netWeight',
  'ritualGuidance',
  'ritualPrePhrase',
  'ritualPhrase',
  'ritualComplementaryText',
  'precautions',
  'compositionInci',
] as const;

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
  return new NextRequest(url, { headers: { cookie: `adminAccessToken=${token}` } });
}

/** Default category for products created by this file; resolved before any test runs. */
let oleoCategoryId: string;
beforeAll(async () => {
  oleoCategoryId = await testCategoryId('Óleo');
});

async function seedProduct(over: {
  name: string;
  categoryId?: string;
  createdAt?: Date;
}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: over.name,
    categoryId: over.categoryId ?? oleoCategoryId,
    tarotCard: 'A Estrela',
    description: 'seed',
    ...validPhysicalFiscal,
    ...validDescriptive,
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
    expect(res.status).toBe(401);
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

  it('filters by the related category name and returns it as the category string', async () => {
    const token = await adminToken();
    const kitName = `Kit ${TAG}`;
    const kitId = await testCategoryId(kitName);
    await seedProduct({ name: `Caixa ${RUN} one`, categoryId: kitId });
    await seedProduct({ name: `Caixa ${RUN} two`, categoryId: kitId });

    const res = await productsGET(
      authedGET(`http://localhost/api/admin/products?q=${encodeURIComponent(kitName)}&limit=100`, token),
    );
    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.data.every((p: { category: string; categoryId: string }) => p.category === kitName && p.categoryId === kitId)).toBe(true);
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

/** Defaults `categoryId` to this file's active "Óleo" category unless the test sets its own. */
function postProduct(token: string, body: Record<string, unknown>) {
  return productsPOST(
    new NextRequest('http://localhost/api/admin/products', {
      method: 'POST',
      headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ categoryId: oleoCategoryId, ...body }),
    }),
  );
}

function patchProduct(token: string, id: string, body: Record<string, unknown>) {
  return productPATCH(
    new NextRequest(`http://localhost/api/admin/products/${id}`, {
      method: 'PATCH',
      headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe('POST/PATCH /api/admin/products — categoryId references an active Category', () => {
  const validBody = {
    tarotCard: 'O Sol',
    description: 'ok',
    ...validPhysicalFiscal,
    ...validDescriptive,
  };

  async function inactiveCategoryId(): Promise<string> {
    const id = await testCategoryId(`Inativa ${TAG}`);
    await db.orm.public.Category.where({ id }).update({ isActive: false, updatedAt: new Date() });
    return id;
  }

  it('rejects an unknown categoryId with 400', async () => {
    const token = await adminToken();
    const res = await postProduct(token, { ...validBody, name: `Unknown cat ${TAG}`, categoryId: crypto.randomUUID() });
    expect(res.status).toBe(400);
  });

  it('rejects a categoryId belonging to an inactive Category with 400', async () => {
    const token = await adminToken();
    const res = await postProduct(token, { ...validBody, name: `Inactive cat ${TAG}`, categoryId: await inactiveCategoryId() });
    expect(res.status).toBe(400);
  });

  it('creates with a valid active categoryId, price/stock defaulted to 0', async () => {
    const token = await adminToken();
    const res = await postProduct(token, {
      ...validBody,
      name: `Good ${TAG}`,
      categoryId: oleoCategoryId,
      price: 999,
      stock: 50,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    createdProductIds.push(data.id);
    expect(data.categoryId).toBe(oleoCategoryId);
    expect(Number(data.price)).toBe(0);
    expect(data.stock).toBe(0);
  });

  it('PATCH rejects moving a product to an unknown or inactive category, leaving it unchanged', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `Move cat ${TAG}` });

    expect((await patchProduct(token, id, { categoryId: crypto.randomUUID() })).status).toBe(400);
    expect((await patchProduct(token, id, { categoryId: await inactiveCategoryId() })).status).toBe(400);
    expect((await db.orm.public.Product.where({ id }).first())?.categoryId).toBe(oleoCategoryId);
  });

  it('PATCH moves a product to another active category', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `Move ok ${TAG}` });
    const blendId = await testCategoryId('Blend');

    const res = await patchProduct(token, id, { categoryId: blendId });
    expect(res.status).toBe(200);
    expect((await db.orm.public.Product.where({ id }).first())?.categoryId).toBe(blendId);
  });

  it('PATCH leaves a product on its now-inactive category when categoryId is not being changed', async () => {
    const token = await adminToken();
    const retiredId = await testCategoryId(`Aposentada ${TAG}`);
    const id = await seedProduct({ name: `Keep cat ${TAG}`, categoryId: retiredId });
    await db.orm.public.Category.where({ id: retiredId }).update({ isActive: false, updatedAt: new Date() });

    const res = await patchProduct(token, id, { name: `Keep cat renamed ${TAG}`, categoryId: retiredId });
    expect(res.status).toBe(200);
    expect((await db.orm.public.Product.where({ id }).first())?.categoryId).toBe(retiredId);
  });
});

describe('POST /api/admin/products — physical & fiscal group', () => {
  const baseBody = {
    name: `PF ${TAG}`,
    tarotCard: 'A Estrela',
    description: 'ok',
    ...validDescriptive,
  };

  it('rejects a create that omits the physical/fiscal fields with 400', async () => {
    const token = await adminToken();
    const res = await postProduct(token, baseBody);
    expect(res.status).toBe(400);
  });

  it.each([
    ['ncm', '123'],
    ['cfop', '51022'],
    ['originCode', 9],
    ['weightGrams', 0],
  ] as const)('rejects a malformed %s with 400', async (field, value) => {
    const token = await adminToken();
    const res = await postProduct(token, {
      ...baseBody,
      ...validPhysicalFiscal,
      [field]: value,
    });
    expect(res.status).toBe(400);
  });

  it('persists all eight fields on a valid create (numbers coerced from strings)', async () => {
    const token = await adminToken();
    const res = await postProduct(token, {
      ...baseBody,
      name: `PF ok ${TAG}`,
      weightGrams: '150',
      heightMm: '110',
      widthMm: '60',
      lengthMm: '60',
      ncm: '33030010',
      cfop: '5102',
      originCode: '0',
      unidadeComercial: 'UN',
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    createdProductIds.push(data.id);
    expect(data).toMatchObject({
      weightGrams: 150,
      heightMm: 110,
      widthMm: 60,
      lengthMm: 60,
      ncm: '33030010',
      cfop: '5102',
      originCode: 0,
      unidadeComercial: 'UN',
    });
  });

  it('PATCH validates a single physical/fiscal field and changes only it', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `PF patch ${TAG}` });

    const bad = await patchProduct(token, id, { ncm: 'nope' });
    expect(bad.status).toBe(400);

    const ok = await patchProduct(token, id, { ncm: '33049900' });
    expect(ok.status).toBe(200);
    const { data } = await ok.json();
    expect(data.ncm).toBe('33049900');
    expect(data.weightGrams).toBe(validPhysicalFiscal.weightGrams);
  });

  it('PATCH refuses to clear a physical/fiscal field to null with 400', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `PF patch null ${TAG}` });
    const res = await patchProduct(token, id, { weightGrams: null });
    expect(res.status).toBe(400);
  });
});

describe('POST/PATCH /api/admin/products — mandatory descriptive fields (product-content-completeness)', () => {
  const baseBody = {
    name: `Desc ${TAG}`,
    tarotCard: 'A Estrela',
    description: 'ok',
    ...validPhysicalFiscal,
    ...validDescriptive,
  };

  it('persists all nine fields verbatim on create — no silent null substitution', async () => {
    const token = await adminToken();
    const res = await postProduct(token, { ...baseBody, name: `Desc full ${TAG}` });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    createdProductIds.push(data.id);
    expect(data.aromaNotesJson).toEqual(validDescriptive.aromaNotesJson);
    expect(data.ingredients).toBe(validDescriptive.ingredients);
    expect(data.volume).toBe(validDescriptive.volume);
    expect(data.netWeight).toBe(validDescriptive.netWeight);
    expect(data.ritualGuidance).toBe(validDescriptive.ritualGuidance);
    expect(data.ritualPrePhrase).toBe(validDescriptive.ritualPrePhrase);
    expect(data.ritualPhrase).toBe(validDescriptive.ritualPhrase);
    expect(data.ritualComplementaryText).toBe(validDescriptive.ritualComplementaryText);
    expect(data.precautions).toBe(validDescriptive.precautions);
    expect(data.compositionInci).toBe(validDescriptive.compositionInci);
  });

  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)(
    'rejects a create omitting %s with 400 and creates no row',
    async (field) => {
      const token = await adminToken();
      const name = `Desc missing ${field} ${TAG}`;
      const body: Record<string, unknown> = { ...baseBody, name };
      delete body[field];
      const res = await postProduct(token, body);
      expect(res.status).toBe(400);

      const found = await db.orm.public.Product.where((p) => p.name.eq(name)).first();
      expect(found).toBeNull();
    },
  );

  it('rejects a create omitting aromaNotesJson with 400 and creates no row', async () => {
    const token = await adminToken();
    const name = `Desc missing aromaNotesJson ${TAG}`;
    const body: Record<string, unknown> = { ...baseBody, name };
    delete body.aromaNotesJson;
    const res = await postProduct(token, body);
    expect(res.status).toBe(400);

    const found = await db.orm.public.Product.where((p) => p.name.eq(name)).first();
    expect(found).toBeNull();
  });

  it.each(DESCRIPTIVE_REQUIRED_TEXT_FIELDS)(
    'PATCH rejects clearing %s to null with 400 and leaves the row unchanged',
    async (field) => {
      const token = await adminToken();
      const id = await seedProduct({ name: `Desc patch null ${field} ${TAG}` });

      const res = await patchProduct(token, id, { [field]: null });
      expect(res.status).toBe(400);

      const row = await db.orm.public.Product.where({ id }).first();
      expect(row?.[field as keyof typeof row]).toBe(validDescriptive[field as keyof typeof validDescriptive]);
    },
  );

  it('PATCH rejects clearing aromaNotesJson to null with 400 and leaves the row unchanged', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `Desc patch null aromaNotesJson ${TAG}` });

    const res = await patchProduct(token, id, { aromaNotesJson: null });
    expect(res.status).toBe(400);

    const row = await db.orm.public.Product.where({ id }).first();
    expect(row?.aromaNotesJson).toEqual(validDescriptive.aromaNotesJson);
  });

  it('PATCH persists a valid update to the nine fields', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `Desc patch ${TAG}` });

    const set = await patchProduct(token, id, {
      aromaNotesJson: [{ name: 'Cedro', description: 'Terroso.' }],
      precautions: 'Manter fora do alcance de crianças.',
      compositionInci: 'Cedrus atlantica oil',
    });
    expect(set.status).toBe(200);
    const setData = (await set.json()).data;
    expect(setData.aromaNotesJson).toEqual([{ name: 'Cedro', description: 'Terroso.' }]);
    expect(setData.precautions).toBe('Manter fora do alcance de crianças.');
    expect(setData.compositionInci).toBe('Cedrus atlantica oil');
  });
});

// admin-layout-legibility D1: Batch → Product is a Restrict FK, so deleting a
// product with a batch raised a raw 500. Test gap: no fixture had a batch.
describe('DELETE /api/admin/products/[id] — a product with history', () => {
  it('answers 409 with pt-BR copy and keeps the product', async () => {
    const token = await adminToken();
    const id = await seedProduct({ name: `Com lote ${crypto.randomUUID().slice(0, 6)}` });
    const batchId = crypto.randomUUID();
    await db.orm.public.Batch.create({
      id: batchId,
      productId: id,
      totalQuantity: 5,
      availableQuantity: 5,
      preSalePrice: null,
      regularPrice: '80.00',
      status: 'ACTIVE',
    });
    try {
      const res = await productDELETE(
        new NextRequest(`http://localhost/api/admin/products/${id}`, {
          method: 'DELETE',
          headers: { cookie: `adminAccessToken=${token}` },
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('Este produto já tem lotes ou pedidos e não pode ser excluído.');
      expect(await db.orm.public.Product.where({ id }).first()).not.toBeNull();
    } finally {
      await db.orm.public.Batch.where({ id: batchId }).delete().catch(() => {});
    }
  });
});

describe('POST/PATCH /api/admin/products: product slug (product-slugs)', () => {
  const body = { tarotCard: 'O Sol', description: 'ok', ...validPhysicalFiscal, ...validDescriptive };
  const slugName = `Ólèo Slug ${TAG}`;
  const baseSlug = `oleo-slug-${TAG}`.toLowerCase();

  async function create(token: string, name: string): Promise<{ id: string; slug: string }> {
    const res = await postProduct(token, { ...body, name, categoryId: oleoCategoryId });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    createdProductIds.push(data.id);
    return data;
  }

  it('assigns a slug from the name, with -2 for a repeated name', async () => {
    const token = await adminToken();
    const first = await create(token, slugName);
    expect(first.slug).toBe(baseSlug);
    const second = await create(token, slugName);
    expect(second.slug).toBe(`${baseSlug}-2`);
  });

  it('keeps the slug when the product is renamed, and ignores a slug in the PATCH body', async () => {
    const token = await adminToken();
    const { id, slug } = await create(token, `Rename ${TAG}`);
    expect((await patchProduct(token, id, { name: `Renamed ${TAG}`, slug: 'hijacked' })).status).toBe(200);
    expect((await db.orm.public.Product.where({ id }).first())?.slug).toBe(slug);
  });

  it('gives concurrent creates of the same name distinct slugs', async () => {
    const token = await adminToken();
    const name = `Race ${TAG}`;
    const created = await Promise.all([create(token, name), create(token, name), create(token, name)]);
    expect(new Set(created.map((c) => c.slug)).size).toBe(3);
  });
});

