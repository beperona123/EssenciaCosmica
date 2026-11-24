import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { GET as ordersGET } from '@/app/api/admin/orders/route';
import { PATCH as orderPATCH } from '@/app/api/admin/orders/[id]/route';
import { POST as manualNfePOST } from '@/app/api/admin/orders/[id]/nfe/manual/route';
import { POST as dispatchPOST } from '@/app/api/admin/shipments/dispatch/route';
import { update as updateStoreConfig, __resetCacheForTests } from '@/services/config/store-config.service';
import { testCategoryId } from './fixtures/category';
import { danfePdfBytes, nfeProcXml, NFE_PROC_CHAVE } from '../nfeProcFixture';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
  process.env.MOCK_S3 = '1';
  process.env.MOCK_SUPERFRETE = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
  delete process.env.MOCK_S3;
  delete process.env.MOCK_SUPERFRETE;
});

beforeEach(async () => {
  __resetCacheForTests();
  await updateStoreConfig({
    cnpj: '11222333000181',
    superFreteFromCep: '01001000',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@essenciacosmica.com',
    razaoSocial: 'Essência Cósmica Comércio de Cosméticos LTDA',
    inscricaoEstadual: '110042490114',
    logradouro: 'Rua das Flores',
    numero: '123',
    bairro: 'Centro',
    municipio: 'São Paulo',
    cep: '01001000',
    uf: 'SP',
  });
});

async function adminToken(): Promise<string> {
  const email = `admin-presale-nfe-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Presale NFe Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function seedPaidPreSaleOrder(
  orderStatus: 'PAYMENT_APPROVED' | 'AWAITING_PAYMENT' | 'CANCELLED' = 'PAYMENT_APPROVED',
): Promise<{ orderId: string; shipmentId: string }> {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-presale-nfe-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Pré-Venda',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: 'Óleo Pré-Venda',
    description: 'Um blend ritualístico.',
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
    ncm: '33019090',
    cfop: '5102',
    originCode: 0,
    unidadeComercial: 'UN',
    price: '100.00',
    stock: 10,
    updatedAt: new Date(),
  });

  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    preSalePrice: '90.00',
    regularPrice: '100.00',
    status: 'PRE_SALE',
    launchDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    createdAt: new Date(),
  });

  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: orderStatus,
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
    quantity: 1,
    price: '100.00',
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
    ibge: '3304557',
    createdAt: new Date(),
  });

  const quoteId = crypto.randomUUID();
  await db.orm.public.ShippingQuote.create({
    id: quoteId,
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
    isEstimated: false,
    lockedAt: new Date(),
    createdAt: new Date(),
  });
  await db.orm.public.Order.where({ id: orderId }).update({ shippingQuoteId: quoteId });

  const shipmentId = crypto.randomUUID();
  await db.orm.public.Shipment.create({
    id: shipmentId,
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: 'DRAFT',
    provider: 'superfrete',
    toName: 'Maria Silva',
    toCep: '20040020',
    toStreet: 'Rua B',
    toNumber: '10',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return { orderId, shipmentId };
}

function uploadManual(token: string, orderId: string, chave = NFE_PROC_CHAVE) {
  const form = new FormData();
  form.append('xml', new File([nfeProcXml({ chave })], 'nfe.xml', { type: 'text/xml' }));
  form.append('danfe', new File([new Uint8Array(danfePdfBytes(chave))], 'danfe.pdf', { type: 'application/pdf' }));
  return Promise.resolve(
    manualNfePOST(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe/manual`, {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}` },
        body: form,
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

describe('Pre-sale NF-e emission on separation (DB integration)', () => {
  it('requests the NF-e when a paid PRE_SALE order moves to SEPARATING (does not defer to launch)', async () => {
    const token = await adminToken();
    const { orderId } = await seedPaidPreSaleOrder();

    const res = await orderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'SEPARATING' }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );

    expect(res.status).toBe(200);
    const docs = await db.orm.public.FiscalDocument.where({ orderId }).all();
    expect(docs).toHaveLength(1);
    expect(docs[0].status).toBe('PROCESSING');
    expect(docs[0].ref).toBe(`pedido-${orderId}`);
  });

  it('lists paid pre-sale orders in pendingNfe=1, excludes unpaid/cancelled, and returns 409 on a second tab attach', async () => {
    const token = await adminToken();
    const paid = await seedPaidPreSaleOrder('PAYMENT_APPROVED');
    const unpaid = await seedPaidPreSaleOrder('AWAITING_PAYMENT');
    const cancelled = await seedPaidPreSaleOrder('CANCELLED');

    const res = await ordersGET(
      new NextRequest('http://localhost/api/admin/orders?pendingNfe=1&limit=100', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    const rows = body.data as Array<{ id: string; nfeState?: string }>;
    expect(rows.find((r) => r.id === paid.orderId)?.nfeState).toBe('NONE');
    expect(rows.some((r) => r.id === unpaid.orderId)).toBe(false);
    expect(rows.some((r) => r.id === cancelled.orderId)).toBe(false);

    // Two tabs attaching to the same order: first succeeds (201), second gets 409.
    const [tab1, tab2] = await Promise.all([
      uploadManual(token, paid.orderId),
      uploadManual(token, paid.orderId),
    ]);
    expect([tab1.status, tab2.status].sort()).toEqual([201, 409]);

    const after = await ordersGET(
      new NextRequest('http://localhost/api/admin/orders?pendingNfe=1&limit=100', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    const afterRows = (await after.json()).data as Array<{ id: string }>;
    expect(afterRows.some((r) => r.id === paid.orderId)).toBe(false);
  });

  it('pre-sale order paid -> separation without Dados Jah credentials raises task and enters pendingNfe -> manual attach removes it while dispatch stays blocked', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedPaidPreSaleOrder('PAYMENT_APPROVED');

    const prevMock = process.env.MOCK_DADOSJAH;
    const prevEmail = process.env.DADOSJAH_EMAIL;
    const prevPassword = process.env.DADOSJAH_PASSWORD;
    delete process.env.MOCK_DADOSJAH;
    delete process.env.DADOSJAH_EMAIL;
    delete process.env.DADOSJAH_PASSWORD;

    try {
      const sepRes = await orderPATCH(
        new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
          method: 'PATCH',
          headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'SEPARATING' }),
        }),
        { params: Promise.resolve({ id: orderId }) },
      );
      expect(sepRes.status).toBe(200);
    } finally {
      if (prevMock !== undefined) process.env.MOCK_DADOSJAH = prevMock;
      if (prevEmail !== undefined) process.env.DADOSJAH_EMAIL = prevEmail;
      if (prevPassword !== undefined) process.env.DADOSJAH_PASSWORD = prevPassword;
    }

    const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'NFE_EMISSION_FAILED' }).all();
    expect(tasks.length).toBeGreaterThanOrEqual(1);

    const pendingRes = await ordersGET(
      new NextRequest('http://localhost/api/admin/orders?pendingNfe=1&limit=100', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    const pendingRows = (await pendingRes.json()).data as Array<{ id: string; nfeState?: string }>;
    expect(pendingRows.find((r) => r.id === orderId)?.nfeState).toBe('ERROR');

    const attachChave = '35261011222333000181550010000000301123456789';
    const attachRes = await uploadManual(token, orderId, attachChave);
    expect(attachRes.status).toBe(201);

    const afterAttachRes = await ordersGET(
      new NextRequest('http://localhost/api/admin/orders?pendingNfe=1&limit=100', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    const afterAttachRows = (await afterAttachRes.json()).data as Array<{ id: string }>;
    expect(afterAttachRows.some((r) => r.id === orderId)).toBe(false);

    const dispatchRes = await dispatchPOST(
      new NextRequest('http://localhost/api/admin/shipments/dispatch', {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ shipmentIds: [shipmentId] }),
      }),
    );
    expect(dispatchRes.status).toBe(200);
    const dispatchBody = await dispatchRes.json();
    expect(dispatchBody.data).toEqual([
      expect.objectContaining({ shipmentId, ok: false, error: 'PRE_SALE_ITEM_PENDING' }),
    ]);
  });
});
