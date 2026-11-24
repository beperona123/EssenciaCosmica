import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as nfePOST, DELETE as nfeDELETE } from '@/app/api/admin/orders/[id]/nfe/route';
import { GET as nfeSearchGET } from '@/app/api/admin/nfe/route';
import { FiscalSearchService } from '@/services/fiscal/fiscal-search.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { update as updateStoreConfig, __resetCacheForTests } from '@/services/config/store-config.service';
import { testCategoryId } from './fixtures/category';
import { DadosJahService } from '@/services/fiscal/dados-jah.service';
import { ExternalServiceError, ValidationError } from '@/lib/errors';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
});

// emitForOrder now fails closed via assertConfigured() (see
// launch-readiness-seeding) — give it a complete, non-placeholder store
// configuration so POST /nfe can actually run. `setup.ts` truncates
// `StoreConfig` between tests, so the in-process cache must be dropped too.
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
    slug: `slug-${productId}`,
    categoryId: await testCategoryId('oleos'),
    tarotCard: 'A Estrela',
    name: 'Óleo Essencial',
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
    ibge: '3304557',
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

/** Bare-minimum order fixture for `FiscalSearchService` tests — no items/address/quote needed, only `Order` + `User`. */
async function seedUserAndOrder(overrides: { name?: string; email?: string; cpf?: string | null } = {}): Promise<{
  userId: string;
  orderId: string;
  email: string;
}> {
  const userId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  const email = overrides.email ?? `nfe-search-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: userId,
    email,
    name: overrides.name ?? 'Cliente Busca NFe',
    cpf: overrides.cpf ?? null,
    role: 'CUSTOMER',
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
    updatedAt: new Date(),
  });
  return { userId, orderId, email };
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
        headers: { cookie: `adminAccessToken=${token}` },
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

function authedGET(url: string, token: string) {
  return new NextRequest(url, { headers: { cookie: `adminAccessToken=${token}` } });
}

function del(token: string, orderId: string, body: unknown) {
  return Promise.resolve(
    nfeDELETE(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe`, {
        method: 'DELETE',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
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

  // user-facing-errors "Admin sees an actionable provider failure". `jest`
  // isn't an ambient global here, so the provider call is patched directly.
  it('a Dados Jah failure names the provider and suggests a retry, with no raw provider text', async () => {
    const token = await adminToken();
    const orderId = await seedFiscalOrder();
    const originalEmit = DadosJahService.emit;
    const originalError = console.error;
    console.error = () => {};
    DadosJahService.emit = (async () => {
      throw new ExternalServiceError('Falha ao contatar a Dados Jah. SECRET_PROVIDER_BODY');
    }) as typeof originalEmit;
    try {
      const res = await post(token, orderId);
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({ error: 'A Dados Jah não respondeu. Tente novamente.', code: 'EXTERNAL_SERVICE_ERROR' });
    } finally {
      DadosJahService.emit = originalEmit;
      console.error = originalError;
    }
  });

  it('populates dest.enderDest.cMun from OrderShippingAddress.ibge, falls back to CEP lookup, and fails closed when unresolvable', async () => {
    const orderId = await seedFiscalOrder();
    const withStoredIbge = await FiscalService.buildNfePayload(orderId);
    expect((withStoredIbge.dest as { enderDest: { cMun: string } }).enderDest.cMun).toBe('3304557');

    // Null ibge with a CEP present in MOCK_CEP_LOOKUP resolves cMun via fallback.
    await db.orm.public.OrderShippingAddress.where({ orderId }).update({
      ibge: null,
      cep: '01310100',
      city: 'São Paulo',
      state: 'SP',
    });
    const withFallback = await FiscalService.buildNfePayload(orderId);
    expect((withFallback.dest as { enderDest: { cMun: string } }).enderDest.cMun).toBe('3550308');

    // Null ibge with an unresolvable CEP fails closed with ValidationError.
    await db.orm.public.OrderShippingAddress.where({ orderId }).update({
      ibge: null,
      cep: '20040020',
      city: 'Rio de Janeiro',
      state: 'RJ',
    });
    await expect(FiscalService.buildNfePayload(orderId)).rejects.toThrow(ValidationError);
  });

  it('allocates unique sequential ide.nNF strings per (cnpj, serie) under concurrent emitForOrder calls and sets string serie + dhEmi', async () => {
    const orderIds = await Promise.all(Array.from({ length: 5 }, () => seedFiscalOrder()));

    const docs = await Promise.all(orderIds.map((id) => FiscalService.emitForOrder(id)));

    const nNfNumbers = docs.map((doc) => {
      const ide = (doc?.requestPayloadJson as { ide: { nNF: unknown; serie: unknown; dhEmi: unknown } }).ide;
      expect(typeof ide.serie).toBe('string');
      expect(ide.serie).toBe('1');
      expect(String(ide.dhEmi)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
      expect(typeof ide.nNF).toBe('string');
      return Number(ide.nNF);
    });

    expect([...nNfNumbers].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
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

describe('GET /api/admin/nfe (DB integration)', () => {
  it('rejects a non-admin request and returns no fiscal document data', async () => {
    const res = await nfeSearchGET(authedGET('http://localhost/api/admin/nfe', 'not-a-token'));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.data).toBeUndefined();
  });

  it('returns a paginated first page for a valid admin request with no query params', async () => {
    const token = await adminToken();
    const { orderId } = await seedUserAndOrder();
    await seedFiscalDocument(orderId);

    const res = await nfeSearchGET(authedGET('http://localhost/api/admin/nfe', token));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.page).toBe(1);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.total).toBeGreaterThanOrEqual(1);
  });

  it('rejects an invalid status with a validation error, not a 500', async () => {
    const token = await adminToken();
    const res = await nfeSearchGET(authedGET('http://localhost/api/admin/nfe?status=NOT_A_STATUS', token));
    expect(res.status).toBe(400);
  });

  it('rejects an invalid date with a validation error, not a 500', async () => {
    const token = await adminToken();
    const res = await nfeSearchGET(authedGET('http://localhost/api/admin/nfe?dateFrom=not-a-date', token));
    expect(res.status).toBe(400);
  });

  it('includes decrypting download routes (never presigned S3 URLs) when files exist, and omits them for a document with none', async () => {
    const token = await adminToken();
    const { orderId } = await seedUserAndOrder();
    const withFiles = await seedFiscalDocument(orderId, {
      xmlS3Key: `nfe/${orderId}.xml`,
      danfeS3Key: `nfe/${orderId}.pdf`,
    });
    const noFiles = await seedFiscalDocument(orderId, {
      ref: `pedido-${orderId}-r1`,
      status: 'PENDING',
      chave: null,
      authorizedAt: null,
    });

    const res = await nfeSearchGET(authedGET('http://localhost/api/admin/nfe', token));
    expect(res.status).toBe(200);
    const body = await res.json();
    const rowWithFiles = body.data.find((d: { id: string }) => d.id === withFiles);
    const rowNoFiles = body.data.find((d: { id: string }) => d.id === noFiles);

    expect(rowWithFiles.xmlUrl).toBe(`/api/admin/orders/${orderId}/nfe/download?type=xml&documentId=${withFiles}`);
    expect(rowWithFiles.danfeUrl).toBe(`/api/admin/orders/${orderId}/nfe/download?type=danfe&documentId=${withFiles}`);
    expect(rowNoFiles.xmlUrl).toBeNull();
    expect(rowNoFiles.danfeUrl).toBeNull();
  });
});

describe('FiscalSearchService.search (DB integration)', () => {
  it('filters by orderId, customer (name/email/CPF), numero, chave, status, date range, and combinations', async () => {
    const a = await seedUserAndOrder({ name: 'Fulano de Tal', cpf: '12345678900' });
    const b = await seedUserAndOrder({ name: 'Ciclana Souza', cpf: '98765432100' });

    const docA1 = await seedFiscalDocument(a.orderId, {
      numero: '2001',
      chave: 'CHAVE-A1',
      status: 'AUTHORIZED',
      authorizedAt: new Date('2020-01-10T00:00:00.000Z'),
      createdAt: new Date('2020-01-01T00:00:00.000Z'),
    });
    const docA2 = await seedFiscalDocument(a.orderId, {
      ref: `pedido-${a.orderId}-r1`,
      numero: '2002',
      chave: 'CHAVE-A2',
      status: 'CANCELLED',
      authorizedAt: new Date('2020-02-10T00:00:00.000Z'),
      createdAt: new Date('2020-02-01T00:00:00.000Z'),
    });
    const docB1 = await seedFiscalDocument(b.orderId, {
      numero: '2003',
      chave: null,
      status: 'PENDING',
      authorizedAt: null,
      createdAt: new Date('2020-03-01T00:00:00.000Z'),
    });

    expect((await FiscalSearchService.search({ orderId: a.orderId })).data.map((d) => d.id).sort()).toEqual(
      [docA1, docA2].sort(),
    );

    expect((await FiscalSearchService.search({ customer: 'Fulano' })).data.map((d) => d.id).sort()).toEqual(
      [docA1, docA2].sort(),
    );

    expect((await FiscalSearchService.search({ customer: b.email })).data.map((d) => d.id)).toEqual([docB1]);

    expect((await FiscalSearchService.search({ customer: '12345678900' })).data.map((d) => d.id).sort()).toEqual(
      [docA1, docA2].sort(),
    );

    expect((await FiscalSearchService.search({ customer: '123.456.789' })).data.map((d) => d.id).sort()).toEqual(
      [docA1, docA2].sort(),
    );

    expect((await FiscalSearchService.search({ numero: '2002' })).data.map((d) => d.id)).toEqual([docA2]);

    expect((await FiscalSearchService.search({ chave: 'CHAVE-A1' })).data.map((d) => d.id)).toEqual([docA1]);

    expect((await FiscalSearchService.search({ status: 'PENDING' })).data.map((d) => d.id)).toEqual([docB1]);

    // Date range on authorizedAt.
    expect(
      (
        await FiscalSearchService.search({
          dateFrom: new Date('2020-02-01T00:00:00.000Z'),
          dateTo: new Date('2020-02-20T00:00:00.000Z'),
        })
      ).data.map((d) => d.id),
    ).toEqual([docA2]);

    // Date range falls back to createdAt for a document with no authorizedAt yet.
    expect(
      (
        await FiscalSearchService.search({
          dateFrom: new Date('2020-02-25T00:00:00.000Z'),
          dateTo: new Date('2020-03-05T00:00:00.000Z'),
        })
      ).data.map((d) => d.id),
    ).toEqual([docB1]);

    // Status + date range together.
    expect(
      (
        await FiscalSearchService.search({
          status: 'CANCELLED',
          dateFrom: new Date('2020-02-01T00:00:00.000Z'),
          dateTo: new Date('2020-02-20T00:00:00.000Z'),
        })
      ).data.map((d) => d.id),
    ).toEqual([docA2]);

    // No filters: every document, paginated (see the dedicated pagination test below for ordering guarantees).
    const all = await FiscalSearchService.search({});
    expect(all.total).toBe(3);
    expect(all.data.map((d) => d.id).sort()).toEqual([docA1, docA2, docB1].sort());
  });
});

describe('FiscalSearchService.search — deterministic ordering and pagination (DB integration)', () => {
  it('pages through results with no overlap and no gaps, ordered by createdAt desc', async () => {
    const { orderId } = await seedUserAndOrder();
    const ids = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        seedFiscalDocument(orderId, {
          ref: `pedido-${orderId}-r${i}`,
          createdAt: new Date(Date.UTC(2020, 0, i + 1)),
        }),
      ),
    );
    // createdAt desc → newest (index 3) first.
    const expectedOrder = [...ids].reverse();

    const page1 = await FiscalSearchService.search({ page: 1, limit: 2 });
    const page2 = await FiscalSearchService.search({ page: 2, limit: 2 });

    expect(page1.total).toBe(4);
    expect(page1.data.map((d) => d.id)).toEqual(expectedOrder.slice(0, 2));
    expect(page2.data.map((d) => d.id)).toEqual(expectedOrder.slice(2, 4));

    const seenOnBothPages = page1.data.filter((d) => page2.data.some((p) => p.id === d.id));
    expect(seenOnBothPages).toEqual([]);
  });
});
