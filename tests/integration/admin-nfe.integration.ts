import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as nfePOST, DELETE as nfeDELETE } from '@/app/api/admin/orders/[id]/nfe/route';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
});

async function adminToken(): Promise<string> {
  const email = `admin-nfe-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'NFe Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

/** An order with every fixture `buildNfePayload` needs: a fiscally-classified product, an item, a shipping address, a locked quote. */
async function seedFiscalOrder(): Promise<string> {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-nfe-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    category: 'oleos',
    tarotCard: 'A Estrela',
    name: 'Óleo Essencial',
    description: 'Um blend ritualístico.',
    ingredients: 'Óleos vegetais e essenciais.',
    volume: '10ml',
    ritualGuidance: 'Aplique respirando fundo.',
    aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    ritualPrePhrase: 'Antes de aplicar,',
    ritualPhrase: 'respire fundo.',
    ritualComplementaryText: 'Que seja.',
    precautions: 'Evite contato com os olhos.',
    compositionInci: 'Lavandula angustifolia oil',
    ncm: '33019090',
    cfop: '5102',
    originCode: 0,
    unidadeComercial: 'UN',
    price: '50.00',
    stock: 10,
    updatedAt: new Date(),
  });

  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'PAYMENT_APPROVED',
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    postedAt: null,
    updatedAt: new Date(),
  });

  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity: 2,
    price: '50.00',
  });

  await db.orm.public.OrderShippingAddress.create({
    id: crypto.randomUUID(),
    orderId,
    recipientName: 'Maria Silva',
    recipientCpf: '12345678909',
    cep: '20040020',
    street: 'Rua B',
    number: '10',
    district: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
    createdAt: new Date(),
  });

  await db.orm.public.ShippingQuote.create({
    id: crypto.randomUUID(),
    orderId,
    source: 'SUPERFRETE_LIVE',
    fromCep: '01310100',
    toCep: '20040020',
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

  return orderId;
}

async function seedFiscalDocument(orderId: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.FiscalDocument.create({
    id,
    orderId,
    ref: `pedido-${orderId}`,
    status: 'AUTHORIZED',
    chave: `chave-${orderId}`,
    protocolo: `prot-${orderId}`,
    authorizedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return id;
}

function post(token: string, orderId: string) {
  return Promise.resolve(
    nfePOST(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe`, {
        method: 'POST',
        headers: { cookie: `accessToken=${token}` },
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

function del(token: string, orderId: string, body: unknown) {
  return Promise.resolve(
    nfeDELETE(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe`, {
        method: 'DELETE',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

describe('POST /api/admin/orders/[id]/nfe (DB integration)', () => {
  it('re-emits when there is no AUTHORIZED document, marking the old one superseded', async () => {
    const token = await adminToken();
    const orderId = await seedFiscalOrder();
    const oldDocId = await seedFiscalDocument(orderId, { status: 'AUTHORIZATION_ERROR', chave: null, authorizedAt: null });

    const res = await post(token, orderId);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.ref).toBe(`pedido-${orderId}-r1`);
    expect(body.data.status).toBe('PROCESSING');

    const oldDoc = await db.orm.public.FiscalDocument.where({ id: oldDocId }).first();
    expect(oldDoc?.supersededById).toBe(body.data.id);
  });

  it('returns 409 when the order already has an AUTHORIZED document', async () => {
    const token = await adminToken();
    const orderId = await seedFiscalOrder();
    await seedFiscalDocument(orderId);

    const res = await post(token, orderId);
    expect(res.status).toBe(409);
  });
});

describe('DELETE /api/admin/orders/[id]/nfe (DB integration)', () => {
  it('cancels an authorized, not-yet-posted order within the window given a 20-character justificativa', async () => {
    const token = await adminToken();
    const orderId = await seedFiscalOrder();
    await seedFiscalDocument(orderId);

    const res = await del(token, orderId, { justificativa: '12345678901234567890' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('CANCELLED');
  });

  it('rejects a justificativa shorter than 15 characters with a validation error', async () => {
    const token = await adminToken();
    const orderId = await seedFiscalOrder();
    await seedFiscalDocument(orderId);

    const res = await del(token, orderId, { justificativa: 'muito curta' });
    expect(res.status).toBe(400);
  });

  it('returns 409 when the order has already been posted', async () => {
    const token = await adminToken();
    const orderId = await seedFiscalOrder();
    await db.orm.public.Order.where({ id: orderId }).update({ postedAt: new Date(), updatedAt: new Date() });
    await seedFiscalDocument(orderId);

    const res = await del(token, orderId, { justificativa: '12345678901234567890' });
    expect(res.status).toBe(409);
  });
});
