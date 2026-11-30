import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { GET as ordersGET } from '@/app/api/admin/orders/route';
import { GET as adminOrderGET, PATCH as orderPATCH } from '@/app/api/admin/orders/[id]/route';
import { POST as manualNfePOST, PUT as manualNfePUT } from '@/app/api/admin/orders/[id]/nfe/manual/route';
import { GET as cronReconcileGET } from '@/app/api/cron/nfe-reconcile/route';
import { GET as customerXmlGET } from '@/app/api/orders/[id]/xml/route';
import { GET as customerDanfeGET } from '@/app/api/orders/[id]/danfe/route';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { update as updateStoreConfig, __resetCacheForTests } from '@/services/config/store-config.service';
import { testCategoryId } from './fixtures/category';
import { NFE_PROC_CHAVE, danfePdfBytes, nfeProcXml } from '../nfeProcFixture';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const CRON_SECRET = process.env.CRON_SECRET!;
const REPLACEMENT_CHAVE = '35261011222333000181550010000000201123456786';

interface CapturedBrevoEmail {
  to: Array<{ email: string }>;
  subject: string;
  htmlContent: string;
}

const originalFetch = global.fetch;

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
  process.env.MOCK_S3 = '1';
});

afterAll(() => {
  global.fetch = originalFetch;
  delete process.env.MOCK_DADOSJAH;
  delete process.env.MOCK_S3;
});

beforeEach(async () => {
  __resetCacheForTests();
  await updateStoreConfig({
    cnpj: '11222333000181',
    razaoSocial: 'Essência Cósmica Comércio de Cosméticos LTDA',
    inscricaoEstadual: '110042490114',
    logradouro: 'Rua das Flores',
    numero: '123',
    bairro: 'Centro',
    municipio: 'São Paulo',
    cep: '01001000',
    uf: 'SP',
    superFreteFromCep: '01001000',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@essenciacosmica.com',
  });
});

/**
 * Enables the Brevo HTTP path (`sendTransactionalEmail` -> `sendBrevoEmail`)
 * inside `fn` while capturing every request to `api.brevo.com/v3/smtp/email`
 * without touching the network.
 */
async function withBrevoCapture(
  fn: (sent: CapturedBrevoEmail[]) => Promise<void>,
  options: { failStatus?: number } = {},
): Promise<CapturedBrevoEmail[]> {
  const sent: CapturedBrevoEmail[] = [];
  const prevMockOtp = process.env.MOCK_OTP;
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevFetch = global.fetch;

  delete process.env.MOCK_OTP;
  process.env.BREVO_API_KEY = 'test-brevo-key';
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://api.brevo.com/v3/smtp/email')) {
      if (init?.body) {
        sent.push(JSON.parse(String(init.body)) as CapturedBrevoEmail);
      }
      if (options.failStatus) {
        return {
          ok: false,
          status: options.failStatus,
          text: async () => `Brevo error ${options.failStatus}`,
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ messageId: `msg-${sent.length}` }),
      } as Response;
    }
    return prevFetch(input, init);
  }) as typeof fetch;

  try {
    await fn(sent);
  } finally {
    global.fetch = prevFetch;
    if (prevMockOtp !== undefined) process.env.MOCK_OTP = prevMockOtp;
    else delete process.env.MOCK_OTP;
    if (prevBrevoKey !== undefined) process.env.BREVO_API_KEY = prevBrevoKey;
    else delete process.env.BREVO_API_KEY;
  }
  return sent;
}

async function adminToken(): Promise<string> {
  const email = `admin-nfe-email-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'NFe Email Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

async function customerAccount(): Promise<{ userId: string; email: string; token: string }> {
  const email = `buyer-nfe-email-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Maria Silva',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  return { userId: user.id, email, token: accessToken };
}

async function seedOrder(
  buyerId: string,
  status: 'PAYMENT_APPROVED' | 'AWAITING_PAYMENT' | 'CANCELLED' = 'PAYMENT_APPROVED',
): Promise<string> {
  const orderId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: 'Óleo Pré-Venda',
    description: 'Blend ritualístico.',
    ingredients: 'Óleos vegetais e essenciais.',
    volume: '10ml',
    netWeight: '9g',
    ritualGuidance: 'Respire fundo.',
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
    userId: buyerId,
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
  return orderId;
}

function buildManualForm(chave = NFE_PROC_CHAVE) {
  const form = new FormData();
  form.append('xml', new File([nfeProcXml({ chave })], 'nfe.xml', { type: 'text/xml' }));
  form.append('danfe', new File([new Uint8Array(danfePdfBytes(chave))], 'danfe.pdf', { type: 'application/pdf' }));
  return form;
}

function attachManual(token: string, orderId: string, chave = NFE_PROC_CHAVE) {
  return Promise.resolve(
    manualNfePOST(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe/manual`, {
        method: 'POST',
        headers: { cookie: `adminAccessToken=${token}` },
        body: buildManualForm(chave),
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

function replaceManual(token: string, orderId: string, chave = NFE_PROC_CHAVE) {
  return Promise.resolve(
    manualNfePUT(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe/manual`, {
        method: 'PUT',
        headers: { cookie: `adminAccessToken=${token}` },
        body: buildManualForm(chave),
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

describe('Buyer e-mail on NF-e authorization (DB + Redis integration)', () => {
  it('MVP path: failed auto-emission -> pendingNfe -> parallel manual attach sends exactly one buyer e-mail and serves XML/DANFE only to the owner', async () => {
    const token = await adminToken();
    const buyer = await customerAccount();
    const stranger = await customerAccount();
    const orderId = await seedOrder(buyer.userId, 'PAYMENT_APPROVED');

    // Simulate missing Dados Jah credentials so moving to SEPARATING lands in "NF-e pendente".
    const prevMock = process.env.MOCK_DADOSJAH;
    const prevEmail = process.env.DADOSJAH_EMAIL;
    const prevPassword = process.env.DADOSJAH_PASSWORD;
    delete process.env.MOCK_DADOSJAH;
    delete process.env.DADOSJAH_EMAIL;
    delete process.env.DADOSJAH_PASSWORD;

    try {
      await withBrevoCapture(async (sent) => {
        const sepRes = await orderPATCH(
          new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
            method: 'PATCH',
            headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ status: 'SEPARATING' }),
          }),
          { params: Promise.resolve({ id: orderId }) },
        );
        expect(sepRes.status).toBe(200);
        expect(sent).toHaveLength(0);
      });
    } finally {
      if (prevMock !== undefined) process.env.MOCK_DADOSJAH = prevMock;
      if (prevEmail !== undefined) process.env.DADOSJAH_EMAIL = prevEmail;
      if (prevPassword !== undefined) process.env.DADOSJAH_PASSWORD = prevPassword;
    }

    const pendingRes = await ordersGET(
      new NextRequest('http://localhost/api/admin/orders?pendingNfe=1&limit=100', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    const pendingRows = (await pendingRes.json()).data as Array<{ id: string }>;
    expect(pendingRows.some((r) => r.id === orderId)).toBe(true);

    // Concurrency: two parallel attach requests (double click / two tabs) -> one 201, one 409, one buyer email.
    const sentOnAttach = await withBrevoCapture(async (sent) => {
      const [r1, r2] = await Promise.all([attachManual(token, orderId), attachManual(token, orderId)]);
      expect([r1.status, r2.status].sort()).toEqual([201, 409]);
      expect(sent).toHaveLength(1);

      // Retried request still sends nothing.
      const retry = await attachManual(token, orderId);
      expect(retry.status).toBe(409);
      expect(sent).toHaveLength(1);
    });

    expect(sentOnAttach[0].to).toEqual([{ email: buyer.email }]);
    expect(sentOnAttach[0].subject).toContain(`#${orderId}`);
    expect(sentOnAttach[0].htmlContent).toContain(`/perfil/pedidos/${orderId}/nota-fiscal?arquivo=danfe`);
    expect(sentOnAttach[0].htmlContent).toContain(`/perfil/pedidos/${orderId}/nota-fiscal?arquivo=xml`);
    expect(sentOnAttach[0].htmlContent).toContain(`/perfil/pedidos/${orderId}`);

    const docs = await db.orm.public.FiscalDocument.where({ orderId, status: 'AUTHORIZED' }).all();
    expect(docs).toHaveLength(1);
    expect(docs[0].buyerNotifiedAt).toBeTruthy();

    // Customer XML and DANFE download routes work pre-shipping for the owner, 404 for another customer, 401 unauthenticated.
    const xmlRes = await customerXmlGET(
      new NextRequest(`http://localhost/api/orders/${orderId}/xml`, {
        headers: { cookie: `accessToken=${buyer.token}` },
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(xmlRes.status).toBe(200);
    expect(xmlRes.headers.get('Content-Type')).toBe('application/xml');
    expect(xmlRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await xmlRes.text()).toContain(NFE_PROC_CHAVE);

    const danfeRes = await customerDanfeGET(
      new NextRequest(`http://localhost/api/orders/${orderId}/danfe`, {
        headers: { cookie: `accessToken=${buyer.token}` },
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(danfeRes.status).toBe(200);
    expect(danfeRes.headers.get('Content-Type')).toBe('application/pdf');
    expect(danfeRes.headers.get('Cache-Control')).toBe('private, no-store');

    const strangerXml = await customerXmlGET(
      new NextRequest(`http://localhost/api/orders/${orderId}/xml`, {
        headers: { cookie: `accessToken=${stranger.token}` },
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(strangerXml.status).toBe(404);

    const unauthedXml = await customerXmlGET(
      new NextRequest(`http://localhost/api/orders/${orderId}/xml`),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(unauthedXml.status).toBe(401);
  });

  it('manual replace with same chave sends nothing; replacement with new chave sends once for the new document', async () => {
    const token = await adminToken();
    const buyer = await customerAccount();
    const orderId = await seedOrder(buyer.userId, 'PAYMENT_APPROVED');

    await withBrevoCapture(async (sent) => {
      expect((await attachManual(token, orderId, NFE_PROC_CHAVE)).status).toBe(201);
      expect(sent).toHaveLength(1);

      // Same chave replaces files in-place on the already-notified document -> no second email.
      expect((await replaceManual(token, orderId, NFE_PROC_CHAVE)).status).toBe(200);
      expect(sent).toHaveLength(1);

      // New chave creates a new AUTHORIZED document -> sends one email for it.
      expect((await replaceManual(token, orderId, REPLACEMENT_CHAVE)).status).toBe(200);
      expect(sent).toHaveLength(2);
      expect(sent[1].to).toEqual([{ email: buyer.email }]);
    });
  });

  it('concurrency: cron reconcile and lazy admin-read reconcile racing settle once and send exactly one e-mail', async () => {
    const token = await adminToken();
    const buyer = await customerAccount();
    const orderId = await seedOrder(buyer.userId, 'PAYMENT_APPROVED');

    const docId = crypto.randomUUID();
    const ref = `pedido-${orderId}`;
    await db.orm.public.FiscalDocument.create({
      id: docId,
      orderId,
      ref,
      status: 'PROCESSING',
      emissionRequestedAt: new Date(Date.now() - 5 * 60_000),
      createdAt: new Date(Date.now() - 5 * 60_000),
      updatedAt: new Date(),
    });

    await withBrevoCapture(async (sent) => {
      const [cronRes, lazyRes] = await Promise.all([
        cronReconcileGET(
          new NextRequest('http://localhost/api/cron/nfe-reconcile', {
            headers: { authorization: `Bearer ${CRON_SECRET}` },
          }),
        ),
        adminOrderGET(
          new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
            headers: { cookie: `adminAccessToken=${token}` },
          }),
          { params: Promise.resolve({ id: orderId }) },
        ),
      ]);

      expect(cronRes.status).toBe(200);
      expect(lazyRes.status).toBe(200);
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toEqual([{ email: buyer.email }]);

      // Follow-up reconcile and direct notify remain no-ops.
      expect(await FiscalService.reconcile(ref)).toBe('noop');
      expect(await FiscalService.notifyBuyerIfAuthorized(docId, orderId)).toBe(false);
      expect(sent).toHaveLength(1);
    });

    const doc = await db.orm.public.FiscalDocument.where({ id: docId }).first();
    expect(doc?.status).toBe('AUTHORIZED');
    expect(doc?.buyerNotifiedAt).toBeTruthy();
  });

  it('Brevo failure clears buyerNotifiedAt and raises an AdminTask so a subsequent retry sends exactly once', async () => {
    const token = await adminToken();
    const buyer = await customerAccount();
    const orderId = await seedOrder(buyer.userId, 'PAYMENT_APPROVED');

    await withBrevoCapture(
      async () => {
        const res = await attachManual(token, orderId);
        expect(res.status).toBe(201);
      },
      { failStatus: 500 },
    );

    const docAfterFail = await db.orm.public.FiscalDocument.where({ orderId }).first();
    expect(docAfterFail?.status).toBe('AUTHORIZED');
    expect(docAfterFail?.buyerNotifiedAt).toBeNull();

    const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'NFE_EMISSION_FAILED', status: 'OPEN' }).all();
    expect(tasks).toHaveLength(1);

    // Two racing cron sweeps retry the missed email and send it exactly once.
    await withBrevoCapture(async (sent) => {
      const req = () =>
        cronReconcileGET(
          new NextRequest('http://localhost/api/cron/nfe-reconcile', {
            headers: { authorization: `Bearer ${CRON_SECRET}` },
          }),
        );
      const [r1, r2] = await Promise.all([req(), req()]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toEqual([{ email: buyer.email }]);
    });

    const docAfterRetry = await db.orm.public.FiscalDocument.where({ id: docAfterFail!.id }).first();
    expect(docAfterRetry?.buyerNotifiedAt).toBeTruthy();
    expect(docAfterRetry?.retryCount).toBe(1);
  });

  it('provider-issued AUTHORIZED document whose initial buyer e-mail failed is retried once by cron reconcile', async () => {
    const buyer = await customerAccount();
    const orderId = await seedOrder(buyer.userId, 'PAYMENT_APPROVED');

    const docId = crypto.randomUUID();
    const ref = `pedido-${orderId}`;
    await db.orm.public.FiscalDocument.create({
      id: docId,
      orderId,
      ref,
      status: 'PROCESSING',
      source: 'PROVIDER',
      emissionRequestedAt: new Date(Date.now() - 5 * 60_000),
      createdAt: new Date(Date.now() - 5 * 60_000),
      updatedAt: new Date(),
    });

    // First cron settles to AUTHORIZED while Brevo fails: buyerNotifiedAt stays null, retryCount = 1.
    await withBrevoCapture(
      async () => {
        const res = await cronReconcileGET(
          new NextRequest('http://localhost/api/cron/nfe-reconcile', {
            headers: { authorization: `Bearer ${CRON_SECRET}` },
          }),
        );
        expect(res.status).toBe(200);
      },
      { failStatus: 500 },
    );

    const afterFail = await db.orm.public.FiscalDocument.where({ id: docId }).first();
    expect(afterFail?.status).toBe('AUTHORIZED');
    expect(afterFail?.buyerNotifiedAt).toBeNull();
    expect(afterFail?.retryCount).toBe(1);

    // Next cron retries the buyer e-mail; a third cron run is a no-op.
    await withBrevoCapture(async (sent) => {
      const r1 = await cronReconcileGET(
        new NextRequest('http://localhost/api/cron/nfe-reconcile', {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        }),
      );
      const r2 = await cronReconcileGET(
        new NextRequest('http://localhost/api/cron/nfe-reconcile', {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        }),
      );
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toEqual([{ email: buyer.email }]);
    });

    const afterSuccess = await db.orm.public.FiscalDocument.where({ id: docId }).first();
    expect(afterSuccess?.buyerNotifiedAt).toBeTruthy();
  });

  it('never claims or sends an e-mail for unpaid or cancelled orders', async () => {
    const buyer = await customerAccount();
    const unpaidOrderId = await seedOrder(buyer.userId, 'AWAITING_PAYMENT');
    const cancelledOrderId = await seedOrder(buyer.userId, 'CANCELLED');

    const unpaidDocId = crypto.randomUUID();
    const cancelledDocId = crypto.randomUUID();
    await db.orm.public.FiscalDocument.create({
      id: unpaidDocId,
      orderId: unpaidOrderId,
      ref: `pedido-${unpaidOrderId}`,
      status: 'AUTHORIZED',
      chave: `chave-${unpaidOrderId}`,
      authorizedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db.orm.public.FiscalDocument.create({
      id: cancelledDocId,
      orderId: cancelledOrderId,
      ref: `pedido-${cancelledOrderId}`,
      status: 'AUTHORIZED',
      chave: `chave-${cancelledOrderId}`,
      authorizedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await withBrevoCapture(async (sent) => {
      expect(await FiscalService.notifyBuyerIfAuthorized(unpaidDocId, unpaidOrderId)).toBe(false);
      expect(await FiscalService.notifyBuyerIfAuthorized(cancelledDocId, cancelledOrderId)).toBe(false);
      expect(sent).toHaveLength(0);
    });

    expect((await db.orm.public.FiscalDocument.where({ id: unpaidDocId }).first())?.buyerNotifiedAt).toBeNull();
    expect((await db.orm.public.FiscalDocument.where({ id: cancelledDocId }).first())?.buyerNotifiedAt).toBeNull();
  });
});
