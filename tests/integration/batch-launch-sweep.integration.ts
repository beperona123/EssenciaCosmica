import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { GET as cronGET } from '@/app/api/cron/batch-launch-sweep/route';
import { testCategoryId } from './fixtures/category';

const SECRET = process.env.CRON_SECRET!;
const PAST = new Date(Date.now() - 60_000);
const FUTURE = new Date(Date.now() + 60 * 60_000);

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: `Produto Sweep ${id.slice(0, 8)}`,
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

async function seedBatch(
  productId: string,
  over: {
    status?: 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT';
    launchDate?: Date | null;
    availableQuantity?: number;
  } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id,
    productId,
    totalQuantity: 10,
    availableQuantity: over.availableQuantity ?? 10,
    preSalePrice: null,
    regularPrice: '50.00',
    status: over.status ?? 'PRE_SALE',
    launchDate: over.launchDate === undefined ? PAST : over.launchDate,
  });
  return id;
}

function call(secret?: string) {
  return Promise.resolve(
    cronGET(
      new NextRequest('http://localhost/api/cron/batch-launch-sweep', {
        headers: secret !== undefined ? { authorization: `Bearer ${secret}` } : {},
      }),
    ),
  );
}

describe('GET /api/cron/batch-launch-sweep (DB integration)', () => {
  it('rejects a call with the wrong secret and changes nothing', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { status: 'PRE_SALE', launchDate: PAST });

    const res = await call('wrong-secret');
    expect(res.status).toBe(401);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.status).toBe('PRE_SALE');
  });

  it('rejects a call with no secret', async () => {
    const res = await call();
    expect(res.status).toBe(401);
  });

  it('advances a due PRE_SALE batch with stock to ACTIVE', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { status: 'PRE_SALE', launchDate: PAST, availableQuantity: 5 });

    const res = await call(SECRET);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.advanced).toBeGreaterThanOrEqual(1);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.status).toBe('ACTIVE');
  });

  it('two sweeps at once: both succeed and the batch ends ACTIVE with its stock untouched', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { status: 'PRE_SALE', launchDate: PAST, availableQuantity: 5 });

    const [a, b] = await Promise.all([call(SECRET), call(SECRET)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.status).toBe('ACTIVE');
    expect(batch?.availableQuantity).toBe(5);
  });

  it('advances a due PRE_SALE batch with zero stock to SOLD_OUT', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { status: 'PRE_SALE', launchDate: PAST, availableQuantity: 0 });

    const res = await call(SECRET);
    expect(res.status).toBe(200);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.status).toBe('SOLD_OUT');
  });

  it('leaves a PRE_SALE batch with a future launchDate unchanged', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { status: 'PRE_SALE', launchDate: FUTURE });

    await call(SECRET);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.status).toBe('PRE_SALE');
  });

  it('never advances a DRAFT batch, even with a past launchDate', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { status: 'DRAFT', launchDate: PAST });

    await call(SECRET);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.status).toBe('DRAFT');
  });
});
