import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { OrderService } from '@/services/orders/order.service';
import { POST as orderPOST } from '@/app/api/orders/route';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { testCategoryId } from './fixtures/category';

/**
 * fix-order-zero-stock-marks-sold-out: a sale that takes the last unit marks the
 * batch SOLD_OUT in the same transaction, and units returned by a cancellation
 * bring a batch the system sold out back to its prior state. Test gap closed
 * here: the order specs mocked the batch row and never read its status.
 */
const PASSWORD = 'Sup3r-S3cret!';
const DAY = 24 * 60 * 60 * 1000;

async function customer(): Promise<{ userId: string; token: string; addressId: string }> {
  const email = `buyer-last-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    cpf: '11144477735',
    phone: '11999999999',
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  const address = await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId: user.id,
    cep: '01000-000',
    street: 'Rua Teste',
    number: '100',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  });
  return { userId: user.id, token: accessToken, addressId: address.id };
}

async function seedProduct(): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: `Óleo Última Unidade ${productId.slice(0, 6)}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
    description: 'Item de teste',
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
    price: '100',
    stock: 10,
    updatedAt: new Date(),
  });
  return productId;
}

async function seedBatch(
  productId: string,
  opts: { units: number; status?: 'ACTIVE' | 'PRE_SALE' | 'SOLD_OUT'; launchInDays?: number },
): Promise<string> {
  const batchId = crypto.randomUUID();
  const status = opts.status ?? 'ACTIVE';
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: opts.units,
    availableQuantity: opts.units,
    preSalePrice: status === 'PRE_SALE' ? '90.00' : null,
    regularPrice: '100.00',
    launchDate: opts.launchInDays === undefined ? null : new Date(Date.now() + opts.launchInDays * DAY),
    status,
  });
  return batchId;
}

async function place(buyer: { token: string; addressId: string }, productId: string): Promise<Response> {
  const body = { addressId: buyer.addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 };
  const headers = { cookie: `accessToken=${buyer.token}`, 'content-type': 'application/json' };
  const quote = await quotePOST(new NextRequest('http://localhost/api/orders/quote', { method: 'POST', headers, body: JSON.stringify(body) }));
  const expectedTotal = quote.status === 200 ? ((await quote.json()).data.total as number) : 0;
  return orderPOST(new NextRequest('http://localhost/api/orders', { method: 'POST', headers, body: JSON.stringify({ ...body, expectedTotal }) }));
}

async function buy(productId: string): Promise<string> {
  const res = await place(await customer(), productId);
  expect(res.status).toBe(201);
  return (await res.json()).data.id as string;
}

const batchRow = (batchId: string) => db.orm.public.Batch.where({ id: batchId }).first();
// An unpaid Pix order is cancelled by the system (expiry); only an admin cancels a paid or shipped one.
const cancel = (orderId: string, actor: 'system' | 'admin' = 'system') =>
  OrderService.cancelOrder(orderId, 'teste', actor === 'admin' ? { actor, actorUserId: 'admin-1' } : { actor });

describe('a sale that takes the last unit', () => {
  it('marks an ACTIVE batch SOLD_OUT in the same transaction, with the system marker', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1 });

    await buy(productId);

    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(0);
    expect(batch?.status).toBe('SOLD_OUT');
    expect(batch?.autoSoldOutAt).not.toBeNull();
  });

  it('marks a PRE_SALE batch SOLD_OUT too', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1, status: 'PRE_SALE', launchInDays: 10 });

    await buy(productId);

    expect((await batchRow(batchId))?.status).toBe('SOLD_OUT');
  });

  it('leaves the batch on sale while units remain', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 2 });

    await buy(productId);

    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(1);
    expect(batch?.status).toBe('ACTIVE');
    expect(batch?.autoSoldOutAt).toBeNull();
  });

  it('two buyers racing for the last unit: one order, the batch sold out', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1 });
    const [a, b] = await Promise.all([customer(), customer()]);

    const results = await Promise.all([place(a, productId), place(b, productId)]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(0);
    expect(batch?.status).toBe('SOLD_OUT');
  });
});

describe('units returned to a batch the system sold out', () => {
  it('cancelling the order puts an ACTIVE batch back on sale and clears the marker', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1 });
    const orderId = await buy(productId);

    await cancel(orderId);

    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(1);
    expect(batch?.status).toBe('ACTIVE');
    expect(batch?.autoSoldOutAt).toBeNull();
  });

  it('puts a pre-sale batch whose launch date is still ahead back to PRE_SALE', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1, status: 'PRE_SALE', launchInDays: 10 });
    const orderId = await buy(productId);

    await cancel(orderId);

    expect((await batchRow(batchId))?.status).toBe('PRE_SALE');
  });

  it('puts a pre-sale batch whose launch date has passed back to ACTIVE', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1, status: 'PRE_SALE', launchInDays: 10 });
    const orderId = await buy(productId);
    await db.orm.public.Batch.where({ id: batchId }).update({ launchDate: new Date(Date.now() - DAY) });

    await cancel(orderId);

    expect((await batchRow(batchId))?.status).toBe('ACTIVE');
  });

  it('never revives a batch the admin marked sold out', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 2 });
    const orderId = await buy(productId);
    await db.orm.public.Batch.where({ id: batchId }).update({ status: 'SOLD_OUT' }); // admin: status only

    await cancel(orderId);

    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(2);
    expect(batch?.status).toBe('SOLD_OUT');
  });

  it('keeps the batch sold out and raises one task when a newer batch is already on sale', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1 });
    const orderId = await buy(productId);
    await seedBatch(productId, { units: 5 }); // the admin published the next batch meanwhile

    await cancel(orderId);

    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(1);
    expect(batch?.status).toBe('SOLD_OUT');
    const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'BATCH_RESTOCK_BLOCKED', status: 'OPEN' }).all();
    expect(tasks).toHaveLength(1);
  });

  it('returns no units of a dispatched order, so the batch stays sold out', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1 });
    const orderId = await buy(productId);
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'SHIPPED' });

    await cancel(orderId, 'admin');

    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(0);
    expect(batch?.status).toBe('SOLD_OUT');
  });

  it('a late payment confirmation on the cancelled order does not take the unit again', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 1 });
    const orderId = await buy(productId);
    await cancel(orderId);

    const late = await OrderService.confirmPayment(orderId);

    expect(late.changed).toBe(false);
    const batch = await batchRow(batchId);
    expect(batch?.availableQuantity).toBe(1);
    expect(batch?.status).toBe('ACTIVE');
  });

  it('two cancellations returning units at once lose none (atomic return)', async () => {
    const productId = await seedProduct();
    const batchId = await seedBatch(productId, { units: 3 });
    const first = await buy(productId);
    const second = await buy(productId);

    await Promise.all([cancel(first), cancel(second)]);

    expect((await batchRow(batchId))?.availableQuantity).toBe(3);
  });
});
