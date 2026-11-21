import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as batchesGET, POST as batchesPOST } from '@/app/api/admin/batches/route';
import {
  GET as batchGET,
  PATCH as batchPATCH,
  DELETE as batchDELETE,
} from '@/app/api/admin/batches/[id]/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-batches-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Batches Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedProduct({ sellable = true }: { sellable?: boolean } = {}): Promise<string> {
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
    ...(sellable ? { ncm: '33029019', cfop: '5102', originCode: 0 } : {}),
    updatedAt: new Date(),
  });
  // product-media-required-to-sell: a batch goes on sale only for a product with
  // complete media (1 catalog photo, 1 hover image, 6 carousel photos) and fiscal fields.
  if (sellable) {
    const rows = [
      ['CATALOG_PHOTO', 0],
      ['CATALOG_GIF', 0],
      ...Array.from({ length: 6 }, (_, i) => ['CAROUSEL_PHOTO', i] as const),
    ] as const;
    for (const [mediaType, displayOrder] of rows) {
      await db.orm.public.ProductMedia.create({
        id: crypto.randomUUID(),
        productId: id,
        url: `https://cdn.example.test/${id}/${mediaType}-${displayOrder}.jpg`,
        mediaType,
        displayOrder,
      });
    }
  }
  return id;
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function create(token: string, body: unknown) {
  return Promise.resolve(
    batchesPOST(
      new NextRequest('http://localhost/api/admin/batches', {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

function list(token: string, qs: Record<string, string>) {
  const search = new URLSearchParams(qs).toString();
  return Promise.resolve(
    batchesGET(
      new NextRequest(`http://localhost/api/admin/batches?${search}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    ),
  );
}

function read(token: string, id: string) {
  return Promise.resolve(
    batchGET(
      new NextRequest(`http://localhost/api/admin/batches/${id}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      params(id),
    ),
  );
}

function patch(token: string, id: string, body: unknown) {
  return Promise.resolve(
    batchPATCH(
      new NextRequest(`http://localhost/api/admin/batches/${id}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      params(id),
    ),
  );
}

function remove(token: string, id: string) {
  return Promise.resolve(
    batchDELETE(
      new NextRequest(`http://localhost/api/admin/batches/${id}`, {
        method: 'DELETE',
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      params(id),
    ),
  );
}

/** An order whose only item is `batchId` of `productId`: the FK that makes the batch history. */
async function seedOrderOnBatch(productId: string, batchId: string): Promise<void> {
  const userId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-${userId}@test.com`,
    name: 'Comprador',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'PAYMENT_APPROVED',
    subtotal: '50.00',
    shipping: '0.00',
    discount: '0.00',
    total: '50.00',
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity: 1,
    price: '50.00',
    batchId,
  });
}

const baseBatch = {
  totalQuantity: 10,
  availableQuantity: 10,
  regularPrice: 50,
};

describe('POST /api/admin/batches — at most one ACTIVE-or-PRE_SALE batch per product (DB integration)', () => {
  it('rejects creating a second PRE_SALE batch for a product that already has a PRE_SALE batch', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const first = await create(token, { ...baseBatch, productId, status: 'PRE_SALE' }).then((r) => r.json());
    expect(first.data.status).toBe('PRE_SALE');

    const res = await create(token, { ...baseBatch, productId, status: 'PRE_SALE' });
    expect(res.status).toBe(409);

    const list_ = await db.orm.public.Batch.where({ productId }).all();
    expect(list_.filter((b) => b.status === 'PRE_SALE')).toHaveLength(1);
  });

  it('rejects creating an ACTIVE batch for a product that already has a PRE_SALE batch', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    await create(token, { ...baseBatch, productId, status: 'PRE_SALE' });

    const res = await create(token, { ...baseBatch, productId, status: 'ACTIVE' });
    expect(res.status).toBe(409);
  });

  it('allows creating a DRAFT batch for a product that already has a PRE_SALE batch', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    await create(token, { ...baseBatch, productId, status: 'PRE_SALE' });

    const res = await create(token, { ...baseBatch, productId, status: 'DRAFT' });
    expect(res.status).toBe(201);
  });

  it('allows creating a PRE_SALE batch for a product whose other batches are all SOLD_OUT/DRAFT', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const soldOut = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    await patch(token, soldOut.data.id, { status: 'PRE_SALE' });
    await patch(token, soldOut.data.id, { status: 'ACTIVE' });
    await patch(token, soldOut.data.id, { availableQuantity: 0 });
    await create(token, { ...baseBatch, productId, status: 'DRAFT' });

    const res = await create(token, { ...baseBatch, productId, status: 'PRE_SALE' });
    expect(res.status).toBe(201);
  });
});

describe('Batch_productId_active_presale_key — DB-level partial unique index (DB integration)', () => {
  it('rejects a second concurrently-inserted ACTIVE/PRE_SALE row for the same product, bypassing the service-level check', async () => {
    const productId = await seedProduct();
    await db.orm.public.Batch.create({
      id: crypto.randomUUID(),
      productId,
      ...baseBatch,
      status: 'ACTIVE',
    });

    await expect(
      db.orm.public.Batch.create({
        id: crypto.randomUUID(),
        productId,
        ...baseBatch,
        status: 'PRE_SALE',
      }),
    ).rejects.toThrow();

    const sellable = (await db.orm.public.Batch.where({ productId }).all())
      .filter((b) => b.status === 'ACTIVE' || b.status === 'PRE_SALE');
    expect(sellable).toHaveLength(1);
  });
});

describe('PATCH /api/admin/batches/[id] — status lifecycle enforcement (DB integration)', () => {
  it('advances DRAFT to PRE_SALE (one step forward)', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());

    const res = await patch(token, created.data.id, { status: 'PRE_SALE' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.status).toBe('PRE_SALE');
  });

  it('rejects skipping a step (DRAFT -> ACTIVE)', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());

    const res = await patch(token, created.data.id, { status: 'ACTIVE' });
    expect(res.status).toBe(400);

    const stored = await read(token, created.data.id).then((r) => r.json());
    expect(stored.data.status).toBe('DRAFT');
  });

  it('rejects a reversal (ACTIVE -> DRAFT)', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    await patch(token, created.data.id, { status: 'PRE_SALE' });
    await patch(token, created.data.id, { status: 'ACTIVE' });

    const res = await patch(token, created.data.id, { status: 'DRAFT' });
    expect(res.status).toBe(400);

    const stored = await read(token, created.data.id).then((r) => r.json());
    expect(stored.data.status).toBe('ACTIVE');
  });

  it('allows a PATCH that leaves status unchanged (no transition)', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());

    const res = await patch(token, created.data.id, { status: 'DRAFT', totalQuantity: 20 });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.status).toBe('DRAFT');
    expect(data.totalQuantity).toBe(20);
  });
});

describe('PATCH /api/admin/batches/[id] — at most one ACTIVE-or-PRE_SALE batch per product (DB integration)', () => {
  it('rejects publishing a DRAFT to PRE_SALE while another batch is already PRE_SALE', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    await create(token, { ...baseBatch, productId, status: 'PRE_SALE' });
    const draft = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());

    const res = await patch(token, draft.data.id, { status: 'PRE_SALE' });
    expect(res.status).toBe(409);

    const stored = await read(token, draft.data.id).then((r) => r.json());
    expect(stored.data.status).toBe('DRAFT');
  });

  it('rejects advancing a DRAFT batch to PRE_SALE while another batch is already ACTIVE', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const active = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    await patch(token, active.data.id, { status: 'PRE_SALE' });
    await patch(token, active.data.id, { status: 'ACTIVE' });

    const other = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    const res = await patch(token, other.data.id, { status: 'PRE_SALE' });
    expect(res.status).toBe(409);

    const stored = await read(token, other.data.id).then((r) => r.json());
    expect(stored.data.status).toBe('DRAFT');
  });

  it('still enforces the forward-only ladder and auto-SOLD_OUT rule alongside the uniqueness check', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());

    const skip = await patch(token, created.data.id, { status: 'ACTIVE' });
    expect(skip.status).toBe(400);

    await patch(token, created.data.id, { status: 'PRE_SALE' });
    const advanced = await patch(token, created.data.id, { status: 'ACTIVE' });
    expect(advanced.status).toBe(200);

    const zeroStock = await patch(token, created.data.id, { availableQuantity: 0 });
    expect(zeroStock.status).toBe(200);
    expect((await zeroStock.json()).data.status).toBe('SOLD_OUT');
  });
});

describe('PATCH /api/admin/batches/[id] — auto SOLD_OUT on zero stock (DB integration)', () => {
  it('auto-transitions an ACTIVE batch to SOLD_OUT when availableQuantity is set to 0', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    await patch(token, created.data.id, { status: 'PRE_SALE' });
    await patch(token, created.data.id, { status: 'ACTIVE' });

    const res = await patch(token, created.data.id, { availableQuantity: 0 });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.status).toBe('SOLD_OUT');
    expect(data.availableQuantity).toBe(0);
  });

  it('does not auto-transition a DRAFT batch to SOLD_OUT at zero stock (not yet sellable)', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, availableQuantity: 0, status: 'DRAFT' }).then((r) => r.json());

    const res = await patch(token, created.data.id, { totalQuantity: 5 });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.status).toBe('DRAFT');
  });

  it('leaves a positive-stock ACTIVE batch alone', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    await patch(token, created.data.id, { status: 'PRE_SALE' });
    await patch(token, created.data.id, { status: 'ACTIVE' });

    const res = await patch(token, created.data.id, { availableQuantity: 3 });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.status).toBe('ACTIVE');
  });
});

describe('GET /api/admin/batches — DB-level filtering and pagination (DB integration)', () => {
  it('filters by productId and status at the DB query level', async () => {
    const token = await adminToken();
    const productA = await seedProduct();
    const productB = await seedProduct();
    const batchA = await create(token, { ...baseBatch, productId: productA, status: 'DRAFT' }).then((r) => r.json());
    await create(token, { ...baseBatch, productId: productB, status: 'DRAFT' });
    await patch(token, batchA.data.id, { status: 'PRE_SALE' });

    const byProduct = await list(token, { limit: '100', productId: productA }).then((r) => r.json());
    expect((byProduct.data as { productId: string }[]).every((b) => b.productId === productA)).toBe(true);

    const byStatus = await list(token, { limit: '100', status: 'PRE_SALE' }).then((r) => r.json());
    const ids = (byStatus.data as { id: string; status: string }[]).map((b) => b.id);
    expect(ids).toContain(batchA.data.id);
    expect((byStatus.data as { status: string }[]).every((b) => b.status === 'PRE_SALE')).toBe(true);
  });

  it('paginates at the DB query level — page 1 and page 2 partition the same filtered set', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = [];
    for (let i = 0; i < 3; i++) {
      created.push(await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json()));
    }

    const page1 = await list(token, { limit: '2', page: '1', productId }).then((r) => r.json());
    const page2 = await list(token, { limit: '2', page: '2', productId }).then((r) => r.json());

    expect(page1.data.length).toBeLessThanOrEqual(2);
    const seenIds = new Set([...page1.data, ...page2.data].map((b: { id: string }) => b.id));
    expect(seenIds.size).toBe(3);
    expect(page1.total).toBe(page2.total);
    expect(page1.total).toBe(3);
  });
});

// product-media-required-to-sell 1.2: the real route refuses to put a product on
// sale without its media and fiscal fields, and nothing is created.
describe('POST /api/admin/batches — a product that is not sellable', () => {
  it('answers 409 naming what is missing, and creates no batch', async () => {
    const token = await adminToken();
    const productId = await seedProduct({ sellable: false });

    const res = await create(token, { ...baseBatch, productId, status: 'ACTIVE' });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain('Para vender este produto, falta:');
    expect(body.error).toContain('a foto do catálogo');
    expect(body.error).toContain('NCM');
    expect(await db.orm.public.Batch.where({ productId }).all()).toHaveLength(0);
  });
});


// fix-batch-delete-with-orders-guard: an expected business rule must not surface as a 500.
describe('DELETE /api/admin/batches/[id] — batch with orders (DB integration)', () => {
  it('refuses with 409 BATCH_HAS_ORDERS and keeps the batch, which still lists hasOrders', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());
    await seedOrderOnBatch(productId, created.data.id);

    const res = await remove(token, created.data.id);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('BATCH_HAS_ORDERS');

    expect(await db.orm.public.Batch.where({ id: created.data.id }).first()).not.toBeNull();
    const listed = await list(token, { productId }).then((r) => r.json());
    expect(listed.data.find((b: { id: string }) => b.id === created.data.id).hasOrders).toBe(true);
  });

  it('deletes a batch no order references, and its row says hasOrders false before that', async () => {
    const token = await adminToken();
    const productId = await seedProduct();
    const created = await create(token, { ...baseBatch, productId, status: 'DRAFT' }).then((r) => r.json());

    const listed = await list(token, { productId }).then((r) => r.json());
    expect(listed.data.find((b: { id: string }) => b.id === created.data.id).hasOrders).toBe(false);

    const res = await remove(token, created.data.id);
    expect(res.status).toBe(200);
    expect(await db.orm.public.Batch.where({ id: created.data.id }).first()).toBeNull();
  });
});
