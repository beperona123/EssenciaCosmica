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
import { POST as uploadPOST } from '@/app/api/admin/products/[id]/media/upload/route';
import { S3Service } from '@/services/storage/s3.service';
import { MEDIA_MAX_BYTES } from '@/features/admin/schemas/productMedia.schema';
import { onCatalogInvalidate } from '@/lib/cache/catalogCache';
import { testCategoryId } from './fixtures/category';

/**
 * `admin-product-media`: nested media CRUD under a product.
 *
 * Covers the media schema (valid + every invalid case), that `mediaId`
 * operations are scoped to the `productId` in the path, and that `displayOrder`
 * is a non-unique, non-contiguous sort key.
 *
 * Upload (`product-media-cdn`): runs with `MOCK_S3`, so it asserts the key written
 * and the stored URL, not the bytes (design D3); real-app QA covers the bytes.
 *
 * Contract: `openspec/specs/admin-product-media/spec.md`.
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
    slug: `slug-${id}`,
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
    expect((await list('not-a-token', productId)).status).toBe(401);
    expect((await create('not-a-token', productId, validMedia)).status).toBe(401);
    expect((await patch('not-a-token', productId, crypto.randomUUID(), { displayOrder: 2 })).status).toBe(401);
    expect((await remove('not-a-token', productId, crypto.randomUUID())).status).toBe(401);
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

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF\0 photo')]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00 loop', 'latin1');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const sha256 = (bytes: Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');

function upload(
  token: string,
  productId: string,
  file: { bytes: Buffer; name: string; type: string } | null,
  fields: Record<string, string> = { mediaType: 'CATALOG_PHOTO', displayOrder: '1' },
) {
  const form = new FormData();
  if (file) form.append('file', new File([new Uint8Array(file.bytes)], file.name, { type: file.type }));
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return uploadPOST(
    new NextRequest(`http://localhost/api/admin/products/${productId}/media/upload`, {
      method: 'POST',
      headers: { cookie: `adminAccessToken=${token}` },
      body: form,
    }),
    listParams(productId),
  );
}

/** Records every `S3Service.putMediaObject` call made while `fn` runs. */
async function recordingMediaWrites(fn: () => Promise<void>): Promise<unknown[][]> {
  const original = S3Service.putMediaObject;
  const calls: unknown[][] = [];
  S3Service.putMediaObject = (...args) => {
    calls.push(args);
    return original.apply(S3Service, args);
  };
  try {
    await fn();
    return calls;
  } finally {
    S3Service.putMediaObject = original;
  }
}

describe('POST /api/admin/products/[id]/media/upload (product-media-cdn)', () => {
  beforeAll(() => {
    process.env.MOCK_S3 = '1';
    process.env.S3_MEDIA_BUCKET = 'media-bucket';
  });

  afterAll(() => {
    delete process.env.MOCK_S3;
    delete process.env.S3_MEDIA_BUCKET;
  });

  it('stores an admin upload under its content hash and links a /media/... entry', async () => {
    const token = await adminToken();
    const productId = await seedProduct();

    let res: Response;
    const writes = await recordingMediaWrites(async () => {
      res = await upload(token, productId, { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' }, {
        mediaType: 'CAROUSEL_PHOTO',
        displayOrder: '3',
      });
    });

    expect(res!.status).toBe(201);
    const { data } = await res!.json();
    expect(data).toEqual(expect.objectContaining({
      productId,
      url: `/media/${sha256(JPEG)}.jpg`,
      mediaType: 'CAROUSEL_PHOTO',
      displayOrder: 3,
    }));
    expect(writes).toEqual([[`media/${sha256(JPEG)}.jpg`, JPEG, 'image/jpeg']]);
    const rows = await db.orm.public.ProductMedia.where({ productId }).all();
    expect(rows.map((r) => r.url)).toEqual([`/media/${sha256(JPEG)}.jpg`]);
  });

  it('gives the same file the same URL on a second upload (double submit is harmless)', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const file = { bytes: GIF, name: 'loop.gif', type: 'image/gif' };
    const fields = { mediaType: 'CATALOG_GIF', displayOrder: '1' };

    const [first, second] = await Promise.all([upload(token, productId, file, fields), upload(token, productId, file, fields)]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const urls = [(await first.json()).data.url, (await second.json()).data.url];
    expect(urls).toEqual([`/media/${sha256(GIF)}.gif`, `/media/${sha256(GIF)}.gif`]);
  });

  it('invalidates the catalog cache for the product on upload, and not on a rejected file', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const invalidated: unknown[] = [];
    const stop = onCatalogInvalidate((ids) => invalidated.push(ids));
    try {
      await upload(token, productId, { bytes: SVG, name: 'logo.svg', type: 'image/svg+xml' });
      expect(invalidated).toEqual([]);
      expect((await upload(token, productId, { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' })).status).toBe(201);
      expect(invalidated).toEqual([productId]);
    } finally {
      stop();
    }
  });

  it('rejects a non-admin and stores nothing', async () => {
    const productId = await seedProduct();
    let res: Response;
    const writes = await recordingMediaWrites(async () => {
      res = await upload('not-a-token', productId, { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' });
    });
    expect(res!.status).toBe(401);
    expect(writes).toEqual([]);
    expect(await db.orm.public.ProductMedia.where({ productId }).all()).toEqual([]);
  });

  it.each([
    ['an SVG', { bytes: SVG, name: 'logo.svg', type: 'image/svg+xml' }],
    ['an SVG renamed to .png', { bytes: SVG, name: 'logo.png', type: 'image/png' }],
    ['a GIF declared as JPEG', { bytes: GIF, name: 'loop.jpg', type: 'image/jpeg' }],
  ])('rejects %s with 400 and stores nothing', async (_name, file) => {
    const token = await adminToken();
    const productId = await seedProduct();
    let res: Response;
    const writes = await recordingMediaWrites(async () => {
      res = await upload(token, productId, file);
    });
    expect(res!.status).toBe(400);
    expect(writes).toEqual([]);
    expect(await db.orm.public.ProductMedia.where({ productId }).all()).toEqual([]);
  });

  it('rejects an image larger than 8 MB with 400 and stores nothing', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const big = Buffer.concat([JPEG, Buffer.alloc(MEDIA_MAX_BYTES)]);
    let res: Response;
    const writes = await recordingMediaWrites(async () => {
      res = await upload(token, productId, { bytes: big, name: 'big.jpg', type: 'image/jpeg' });
    });
    expect(res!.status).toBe(400);
    expect((await res!.json()).error).toMatch(/8 MB/);
    expect(writes).toEqual([]);
    expect(await db.orm.public.ProductMedia.where({ productId }).all()).toEqual([]);
  });

  it.each([
    ['no file', null, { mediaType: 'CATALOG_PHOTO' }],
    ['an unknown mediaType', { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' }, { mediaType: 'VIDEO' }],
    ['a displayOrder below 1', { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' }, { mediaType: 'CATALOG_PHOTO', displayOrder: '0' }],
  ])('rejects %s with 400', async (_name, file, fields) => {
    const token = await adminToken();
    const productId = await seedProduct();
    expect((await upload(token, productId, file, fields)).status).toBe(400);
    expect(await db.orm.public.ProductMedia.where({ productId }).all()).toEqual([]);
  });

  it('404s for an unknown product and stores nothing', async () => {
    const token = await adminToken();
    let res: Response;
    const writes = await recordingMediaWrites(async () => {
      res = await upload(token, crypto.randomUUID(), { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' });
    });
    expect(res!.status).toBe(404);
    expect(writes).toEqual([]);
  });

  it('lets an uploaded entry be patched with its /media/... URL sent back unchanged', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const media = (await (await upload(token, productId, { bytes: JPEG, name: 'photo.jpg', type: 'image/jpeg' })).json()).data;

    const res = await patch(token, productId, media.id, { url: media.url, mediaType: 'CAROUSEL_PHOTO', displayOrder: 2 });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(expect.objectContaining({ url: media.url, mediaType: 'CAROUSEL_PHOTO', displayOrder: 2 }));
  });

  it('accepts a /media/<sha256>.<ext> URL when adding by URL, and rejects a made-up /media path', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    expect((await create(token, productId, { ...validMedia, url: `/media/${sha256(JPEG)}.jpg` })).status).toBe(201);
    expect((await create(token, productId, { ...validMedia, url: '/media/../admin.jpg' })).status).toBe(400);
  });
});
