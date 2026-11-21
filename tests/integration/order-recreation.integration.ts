import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { OrderStatus } from '@/lib/constants/order-status';
import { POST as recreatePOST } from '@/app/api/admin/orders/[id]/recreate/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
  process.env.MOCK_SUPERFRETE = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
  delete process.env.MOCK_SUPERFRETE;
});

async function adminToken(): Promise<string> {
  const email = `admin-recreate-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Recreate Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedCustomer(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    email: `c-recreate-${id}@test.com`,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  return id;
}

async function seedProduct(availableQuantity = 100): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: 'Óleo Teste',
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
    stock: availableQuantity,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: availableQuantity,
    availableQuantity,
    preSalePrice: null,
    regularPrice: '100.00',
    status: 'ACTIVE',
  });
  return { productId, batchId };
}

/** A full order — customer, item, shipping address, and locked quote — in the given status. */
async function seedOrder(
  status: OrderStatus,
  overrides: { availableQuantity?: number; state?: string } = {},
): Promise<{ orderId: string; batchId: string }> {
  const orderId = crypto.randomUUID();
  const userId = await seedCustomer();
  const { productId, batchId } = await seedProduct(overrides.availableQuantity ?? 100);

  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status,
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    batchId,
    quantity: 2,
    price: '50.00',
  });
  await db.orm.public.OrderShippingAddress.create({
    id: crypto.randomUUID(),
    orderId,
    recipientName: 'Cliente Teste',
    recipientCpf: '11144477735',
    recipientPhone: '11999999999',
    cep: '01310100',
    street: 'Av. Paulista',
    number: '100',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: overrides.state ?? 'SP',
  });
  await db.orm.public.ShippingQuote.create({
    id: crypto.randomUUID(),
    orderId,
    source: 'SUPERFRETE_LIVE',
    fromCep: '01000000',
    toCep: '01310100',
    serviceId: 1,
    serviceName: 'PAC',
    price: '15.00',
    insuranceValue: '100.00',
    packedWeightGrams: 500,
    packedHeightMm: 100,
    packedWidthMm: 100,
    packedLengthMm: 100,
    createdAt: new Date(),
  });

  return { orderId, batchId };
}

function recreate(token: string | null, id: string, body?: unknown) {
  return Promise.resolve(
    recreatePOST(
      new NextRequest(`http://localhost/api/admin/orders/${id}/recreate`, {
        method: 'POST',
        headers: {
          ...(token ? { cookie: `adminAccessToken=${token}` } : {}),
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    ),
  );
}

describe('POST /api/admin/orders/[id]/recreate (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const { orderId } = await seedOrder('CANCELLED');
    const res = await recreate(null, orderId);
    expect(res.status).toBe(401);
  });

  it('clones a CANCELLED order into a new PAYMENT_APPROVED order and links both', async () => {
    const token = await adminToken();
    const { orderId, batchId } = await seedOrder('CANCELLED');

    const res = await recreate(token, orderId);
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);
    const body = await res.json();
    const newId = body.data.id;
    expect(newId).toBeTruthy();
    expect(newId).not.toBe(orderId);

    const parent = await db.orm.public.Order.where({ id: orderId }).first();
    expect(parent?.status).toBe('REPLACED');
    expect(parent?.replacedByOrderId).toBe(newId);

    const child = await db.orm.public.Order.where({ id: newId }).first();
    expect(child?.status).toBe('PAYMENT_APPROVED');
    expect(child?.recreatedFromOrderId).toBe(orderId);
    expect(child?.paidViaRecreation).toBe(true);
    expect(Number(child?.subtotal)).toBe(100);
    expect(Number(child?.total)).toBe(115);

    const items = await db.orm.public.OrderItem.where({ orderId: newId }).all();
    expect(items).toHaveLength(1);
    expect(Number(items[0].price)).toBe(50);

    // CANCELLED parent → stock was already returned, so recreation
    // re-decrements it back down.
    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(98);
  });

  it('re-quotes freight and recomputes the total when correctedAddress is in a different state', async () => {
    const token = await adminToken();
    const { orderId } = await seedOrder('PAYMENT_APPROVED', { state: 'SP' });
    // The seeded product has no packaging dims, so quoting falls back to the
    // flat per-state ShippingRule — a fresh, seeded price distinguishes a
    // real re-quote for RJ from the parent's locked 15.00 for SP.
    await db.orm.public.ShippingRule.create({
      id: crypto.randomUUID(),
      state: 'RJ',
      price: '30.00',
      isActive: true,
    });

    const res = await recreate(token, orderId, {
      correctedAddress: {
        cep: '20040020',
        street: 'Rua da Alfândega',
        number: '10',
        district: 'Centro',
        city: 'Rio de Janeiro',
        state: 'RJ',
      },
    });
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);
    const { data } = await res.json();

    const address = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(address?.state).toBe('RJ');
    expect(address?.cep).toBe('20040020');
    expect(address?.sourceAddressId).toBeNull();

    const child = await db.orm.public.Order.where({ id: data.id }).first();
    expect(Number(child?.shipping)).toBe(30);
    expect(Number(child?.total)).toBe(130);
  });

  it('refuses a corrected address whose UF does not match its CEP, creating nothing (address-cep-autofill)', async () => {
    const token = await adminToken();
    const { orderId } = await seedOrder('PAYMENT_APPROVED', { state: 'SP' });

    // 01310100 is the MOCK_CEP_LOOKUP fixture for São Paulo/SP.
    const res = await recreate(token, orderId, {
      correctedAddress: {
        cep: '01310100',
        street: 'Avenida Paulista',
        number: '1000',
        district: 'Bela Vista',
        city: 'São Paulo',
        state: 'RJ',
      },
    });

    expect(res.status).toBe(400);
    expect(await res.text()).toContain('O estado não corresponde ao CEP.');
    const parent = await db.orm.public.Order.where({ id: orderId }).first();
    expect(parent?.status).toBe('PAYMENT_APPROVED');
    expect(parent?.replacedByOrderId).toBeNull();
  });

  it('copies the address and shipping verbatim with no correctedAddress', async () => {
    const token = await adminToken();
    const { orderId } = await seedOrder('PAYMENT_APPROVED');

    const res = await recreate(token, orderId);
    expect(res.status).toBe(200);
    const { data } = await res.json();

    const address = await db.orm.public.OrderShippingAddress.where({ orderId: data.id }).first();
    expect(address?.cep).toBe('01310100');
    expect(address?.sourceAddressId).toBeNull();

    const child = await db.orm.public.Order.where({ id: data.id }).first();
    expect(Number(child?.shipping)).toBe(15);
    expect(Number(child?.total)).toBe(115);
  });

  it('closes the batch as SOLD_OUT (system marker) when the re-decrement takes the last units (fix-order-zero-stock-marks-sold-out)', async () => {
    const token = await adminToken();
    const { orderId, batchId } = await seedOrder('CANCELLED', { availableQuantity: 2 });

    const res = await recreate(token, orderId);
    expect(res.status).toBe(200);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(0);
    expect(batch?.status).toBe('SOLD_OUT');
    expect(batch?.autoSoldOutAt).not.toBeNull();
  });

  it('keeps the batch on sale when units remain after the re-decrement', async () => {
    const token = await adminToken();
    const { orderId, batchId } = await seedOrder('CANCELLED', { availableQuantity: 3 });

    expect((await recreate(token, orderId)).status).toBe(200);

    const batch = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batch?.availableQuantity).toBe(1);
    expect(batch?.status).toBe('ACTIVE');
    expect(batch?.autoSoldOutAt).toBeNull();
  });

  it('rejects re-creating a DELIVERED order with a conflict', async () => {
    const token = await adminToken();
    const { orderId } = await seedOrder('DELIVERED');

    const res = await recreate(token, orderId);
    expect(res.status).toBe(409);

    const parent = await db.orm.public.Order.where({ id: orderId }).first();
    expect(parent?.status).toBe('DELIVERED');
  });

  it('treats a second recreate call as a conflict once the parent is already REPLACED', async () => {
    const token = await adminToken();
    const { orderId } = await seedOrder('CANCELLED', { availableQuantity: 100 });

    const first = await recreate(token, orderId);
    expect(first.status).toBe(200);

    const second = await recreate(token, orderId);
    expect(second.status).toBe(409);

    const parent = await db.orm.public.Order.where({ id: orderId }).first();
    expect(parent?.status).toBe('REPLACED');
  });
});
