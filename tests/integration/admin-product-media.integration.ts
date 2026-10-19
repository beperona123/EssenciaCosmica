import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as mediaGET, POST as mediaPOST } from '@/app/api/admin/products/[id]/media/route';
import {
  PATCH as mediaPATCH,
  DELETE as mediaDELETE,
} from '@/app/api/admin/products/[id]/media/[mediaId]/route';
import { testCategoryId } from './fixtures/category';

/**
 * `admin-product-media`: nested media CRUD under a product.
 *
 * Covers the media schema (valid + every invalid case), that `mediaId`
 * operations are scoped to the `productId` in the path, and that `displayOrder`
 * is a non-unique, non-contiguous sort key.
 *
 * Contract: `openspec/changes/add-admin-product-media/specs/admin-product-media/spec.md`.
 */

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

const createdProductIds: string[] = [];

async function adminToken(): Promise<string> {
  const email = `admin-product-media-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Product Media Admin',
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
    name: `Produto Mídia ${id.slice(0, 8)}`,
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
  createdProductIds.push(id);
  return id;
}

function listParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

function itemParams(id: string, mediaId: string) {
  return { params: Promise.resolve({ id, mediaId }) };
}

function list(token: string, productId: string) {
  return mediaGET(
    new NextRequest(`http://localhost/api/admin/products/${productId}/media`, {
      headers: { cookie: `adminAccessToken=${token}` },
    }),
    listParams(productId),
  );
}

function create(token: string, productId: string, body: unknown) {
  return mediaPOST(
    new NextRequest(`http://localhost/api/admin/products/${productId}/media`, {
      method: 'POST',
      headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    listParams(productId),
  );
}

function patch(token: string, productId: string, mediaId: string, body: unknown) {
  return mediaPATCH(
    new NextRequest(`http://localhost/api/admin/products/${productId}/media/${mediaId}`, {
      method: 'PATCH',
      headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    itemParams(productId, mediaId),
  );
}

function remove(token: string, productId: string, mediaId: string) {
  return mediaDELETE(
    new NextRequest(`http://localhost/api/admin/products/${productId}/media/${mediaId}`, {
      method: 'DELETE',
      headers: { cookie: `adminAccessToken=${token}` },
    }),
    itemParams(productId, mediaId),
  );
}

const validMedia = {
  url: 'https://cdn.example.com/img/candle.png',
  mediaType: 'CATALOG_PHOTO' as const,
  displayOrder: 1,
};

afterAll(async () => {
  for (const id of createdProductIds) {
    // ProductMedia is FK-cascaded from Product.
    await db.orm.public.Product.where({ id }).delete().catch(() => {});
  }
});

describe('admin-only guard', () => {
  it('rejects a non-admin on every verb', async () => {
    const productId = await seedProduct();
    expect((await list('not-a-token', productId)).status).toBe(403);
    expect((await create('not-a-token', productId, validMedia)).status).toBe(403);
    expect((await patch('not-a-token', productId, crypto.randomUUID(), { displayOrder: 2 })).status).toBe(403);
    expect((await remove('not-a-token', productId, crypto.randomUUID())).status).toBe(403);
  });
});

describe('POST /api/admin/products/[id]/media — media schema', () => {
  it('accepts a valid payload and links it to the product', async () => {
    const token = await adminToken();
    const productId = await seedProduct();

    const res = await create(token, productId, validMedia);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.productId).toBe(productId);
    expect(data.url).toBe(validMedia.url);
    expect(data.mediaType).toBe('CATALOG_PHOTO');
    expect(data.displayOrder).toBe(1);
  });

  it('accepts each allowed mediaType', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    for (const mediaType of ['CATALOG_PHOTO', 'CATALOG_GIF', 'CAROUSEL_PHOTO'] as const) {
      const res = await create(token, productId, { ...validMedia, mediaType });
      expect(res.status).toBe(201);
    }
  });

  it('defaults displayOrder to 1 when omitted', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const res = await create(token, productId, { url: validMedia.url, mediaType: 'CATALOG_PHOTO' });
    expect(res.status).toBe(201);
    expect((await res.json()).data.displayOrder).toBe(1);
  });

  it('rejects a url that is not a valid URL', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const res = await create(token, productId, { ...validMedia, url: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('rejects a mediaType outside the allowed set', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const res = await create(token, productId, { ...validMedia, mediaType: 'HERO_VIDEO' });
    expect(res.status).toBe(400);
  });

  it('rejects a displayOrder below 1', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    expect((await create(token, productId, { ...validMedia, displayOrder: 0 })).status).toBe(400);
    expect((await create(token, productId, { ...validMedia, displayOrder: -3 })).status).toBe(400);
  });

  it('rejects a non-integer displayOrder', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const res = await create(token, productId, { ...validMedia, displayOrder: 1.5 });
    expect(res.status).toBe(400);
  });

  it('404s when the product does not exist', async () => {
    const token = await adminToken();
    const res = await create(token, crypto.randomUUID(), validMedia);
    expect(res.status).toBe(404);
  });
});

describe('GET /api/admin/products/[id]/media', () => {
  it('lists only the target product\'s media', async () => {
    const token = await adminToken();
    const productA = await seedProduct();
    const productB = await seedProduct();
    await create(token, productA, { ...validMedia, displayOrder: 1 });
    await create(token, productA, { ...validMedia, displayOrder: 2 });
    await create(token, productB, { ...validMedia, displayOrder: 1 });

    const res = await list(token, productA);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toHaveLength(2);
    expect(data.every((m: { productId: string }) => m.productId === productA)).toBe(true);
  });
});

describe('displayOrder is a non-unique, non-contiguous sort key', () => {
  it('accepts duplicate and gapped displayOrder values for the same product', async () => {
    const token = await adminToken();
    const productId = await seedProduct();

    expect((await create(token, productId, { ...validMedia, displayOrder: 5 })).status).toBe(201);
    expect((await create(token, productId, { ...validMedia, displayOrder: 5 })).status).toBe(201);
    expect((await create(token, productId, { ...validMedia, displayOrder: 99 })).status).toBe(201);

    const { data } = await (await list(token, productId)).json();
    expect(data).toHaveLength(3);
  });

  it('does not renumber siblings when one entry is deleted', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const first = (await (await create(token, productId, { ...validMedia, displayOrder: 1 })).json()).data;
    await create(token, productId, { ...validMedia, displayOrder: 2 });
    const third = (await (await create(token, productId, { ...validMedia, displayOrder: 3 })).json()).data;

    expect((await remove(token, productId, first.id)).status).toBe(200);

    const { data } = await (await list(token, productId)).json();
    expect(data.map((m: { displayOrder: number }) => m.displayOrder).sort()).toEqual([2, 3]);
    expect(data.find((m: { id: string }) => m.id === third.id).displayOrder).toBe(3);
  });
});

describe('PATCH/DELETE /api/admin/products/[id]/media/[mediaId]', () => {
  it('updates an existing entry', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const media = (await (await create(token, productId, validMedia)).json()).data;

    const res = await patch(token, productId, media.id, {
      url: 'https://cdn.example.com/img/updated.gif',
      mediaType: 'CATALOG_GIF',
      displayOrder: 4,
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.url).toBe('https://cdn.example.com/img/updated.gif');
    expect(data.mediaType).toBe('CATALOG_GIF');
    expect(data.displayOrder).toBe(4);
  });

  it('deletes an existing entry and leaves the rest untouched', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const a = (await (await create(token, productId, { ...validMedia, displayOrder: 1 })).json()).data;
    const b = (await (await create(token, productId, { ...validMedia, displayOrder: 2 })).json()).data;

    expect((await remove(token, productId, a.id)).status).toBe(200);
    const { data } = await (await list(token, productId)).json();
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe(b.id);
  });

  it('404s on a mediaId that matches no entry for the product', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    expect((await patch(token, productId, crypto.randomUUID(), { displayOrder: 2 })).status).toBe(404);
    expect((await remove(token, productId, crypto.randomUUID())).status).toBe(404);
  });
});

describe('mediaId operations are scoped to the productId in the path', () => {
  it('cannot PATCH another product\'s media through this product\'s path', async () => {
    const token = await adminToken();
    const productA = await seedProduct();
    const productB = await seedProduct();
    const mediaA = (await (await create(token, productA, { ...validMedia, url: 'https://cdn.example.com/a.png' })).json()).data;

    const res = await patch(token, productB, mediaA.id, { url: 'https://cdn.example.com/hijacked.png' });
    expect(res.status).toBe(404);

    // Product A's entry is untouched.
    const { data } = await (await list(token, productA)).json();
    expect(data[0].url).toBe('https://cdn.example.com/a.png');
  });

  it('cannot DELETE another product\'s media through this product\'s path', async () => {
    const token = await adminToken();
    const productA = await seedProduct();
    const productB = await seedProduct();
    const mediaA = (await (await create(token, productA, validMedia)).json()).data;

    const res = await remove(token, productB, mediaA.id);
    expect(res.status).toBe(404);

    const { data } = await (await list(token, productA)).json();
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe(mediaA.id);
  });
});
