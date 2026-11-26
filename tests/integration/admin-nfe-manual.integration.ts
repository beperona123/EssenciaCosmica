import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as manualNfePOST, PUT as manualNfePUT } from '@/app/api/admin/orders/[id]/nfe/manual/route';
import { DELETE as nfeDELETE } from '@/app/api/admin/orders/[id]/nfe/route';
import { update as updateStoreConfig, __resetCacheForTests } from '@/services/config/store-config.service';
import { DadosJahService } from '@/services/fiscal/dados-jah.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { S3Service } from '@/services/storage/s3.service';
import { NFE_PROC_CHAVE, danfePdfBytes, nfeProcXml } from '../nfeProcFixture';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

beforeAll(() => {
  process.env.MOCK_S3 = '1';
  process.env.MOCK_DADOSJAH = '1';
});

afterAll(() => {
  delete process.env.MOCK_S3;
  delete process.env.MOCK_DADOSJAH;
});

beforeEach(async () => {
  __resetCacheForTests();
  await updateStoreConfig({ cnpj: '11222333000181' });
});

async function adminToken(): Promise<string> {
  const email = `admin-nfe-manual-${crypto.randomUUID()}@test.com`;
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

/** A paid R$ 115,00 order for buyer CPF 123.456.789-09 — what `nfeProcXml()` describes by default. */
async function seedPaidOrder(status: 'PAYMENT_APPROVED' | 'AWAITING_PAYMENT' = 'PAYMENT_APPROVED'): Promise<string> {
  const orderId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-nfe-manual-${userId}@test.com`,
    name: 'Maria Silva',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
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
  return orderId;
}

async function seedDocument(orderId: string, status: 'AUTHORIZED' | 'PROCESSING' | 'ERROR'): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.FiscalDocument.create({
    id,
    orderId,
    ref: `pedido-${orderId}`,
    status,
    chave: status === 'AUTHORIZED' ? `chave-${orderId}` : null,
    authorizedAt: status === 'AUTHORIZED' ? new Date() : null,
    createdAt: new Date(Date.now() - 60_000),
    updatedAt: new Date(),
  });
  return id;
}

function upload(
  token: string,
  orderId: string,
  files: { xml?: File | string; danfe?: File | null } = {},
) {
  const form = new FormData();
  const xml = files.xml ?? nfeProcXml();
  if (xml !== '') form.append('xml', typeof xml === 'string' ? new File([xml], 'nfe.xml', { type: 'text/xml' }) : xml);
  const danfe = files.danfe === undefined ? pdf() : files.danfe;
  if (danfe) form.append('danfe', danfe);
  return Promise.resolve(
    manualNfePOST(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe/manual`, {
        method: 'POST',
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
        body: form,
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}


/**
 * Records every call to `target[method]` (still running the original) while
 * `fn` runs. `jest` isn't an ambient global under this ESM integration config,
 * so patch and restore in `finally` (see auth-error-disclosure.integration.ts).
 */
async function recordingCalls<T extends object, K extends keyof T>(
  target: T,
  method: K,
  fn: () => Promise<unknown>,
): Promise<unknown[][]> {
  const original = target[method] as unknown as (...args: unknown[]) => unknown;
  const calls: unknown[][] = [];
  (target as Record<K, unknown>)[method] = ((...args: unknown[]) => {
    calls.push(args);
    return original.apply(target, args);
  }) as T[K];
  try {
    await fn();
    return calls;
  } finally {
    (target as Record<K, unknown>)[method] = original as T[K];
  }
}

/** A DANFE PDF that prints `chave` (default: the fixture's); `null` prints none. */
function pdf(chave: string | null = NFE_PROC_CHAVE): File {
  return new File([new Uint8Array(danfePdfBytes(chave))], 'danfe.pdf', { type: 'application/pdf' });
}

describe('POST /api/admin/orders/[id]/nfe/manual (DB integration)', () => {
  it('refuses a request without an admin token', async () => {
    const orderId = await seedPaidOrder();
    const res = await upload('', orderId);
    expect(res.status).toBe(401);
  });

  it('records an AUTHORIZED MANUAL document from a valid XML + DANFE and stores both files in S3', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    let res: Response | undefined;
    const put = await recordingCalls(S3Service, 'putObject', async () => {
      res = await upload(token, orderId, { danfe: pdf() });
    });
    expect(res!.status).toBe(201);
    expect((await res!.json()).danfeChaveFound).toBe(true);

    const docs = await db.orm.public.FiscalDocument.where({ orderId }).all();
    expect(docs).toHaveLength(1);
    expect(docs[0]).toEqual(expect.objectContaining({
      status: 'AUTHORIZED',
      source: 'MANUAL',
      ref: `manual-${NFE_PROC_CHAVE}`,
      chave: NFE_PROC_CHAVE,
      numero: '10',
      serie: '1',
      protocolo: '135260000012345',
      xmlS3Key: `nfe/${NFE_PROC_CHAVE}.xml`,
      danfeS3Key: `nfe/${NFE_PROC_CHAVE}.pdf`,
    }));
    expect(put.map(([key, , type]) => [key, type])).toEqual([
      [`nfe/${NFE_PROC_CHAVE}.xml`, 'application/xml'],
      [`nfe/${NFE_PROC_CHAVE}.pdf`, 'application/pdf'],
    ]);

    // What dispatch reads: the order now has an authorized chave.
    await expect(FiscalService.chaveForOrder(orderId)).resolves.toBe(NFE_PROC_CHAVE);
  });

  it('refuses the XML without its DANFE (the buyer receives the DANFE), and stores nothing', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    const res = await upload(token, orderId, { danfe: null });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('DANFE');
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);
  });

  it('accepts a DANFE whose chave it cannot read, and says so for the admin to check', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    const res = await upload(token, orderId, { danfe: pdf(null) });
    expect(res.status).toBe(201);
    expect((await res.json()).danfeChaveFound).toBe(false);
    const doc = await db.orm.public.FiscalDocument.where({ orderId }).first();
    expect(doc?.danfeS3Key).toBe(`nfe/${NFE_PROC_CHAVE}.pdf`);
  });

  it('refuses an XML from another emitter, naming the mismatch, and stores nothing', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    let res: Response | undefined;
    const put = await recordingCalls(S3Service, 'putObject', async () => {
      res = await upload(token, orderId, { xml: nfeProcXml({ cnpj: '99888777000166' }) });
    });
    expect(res!.status).toBe(400);
    expect((await res!.json()).error).toContain('CNPJ do emitente');
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);
    expect(put).toHaveLength(0);
  });

  it.each([
    ['another buyer', { cpf: '98765432100' }],
    ['another total', { vNF: '99.00' }],
    ['no authorization protocol', { withProtocol: false }],
  ])('refuses an XML for %s', async (_label, over) => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    const res = await upload(token, orderId, { xml: nfeProcXml(over) });
    expect(res.status).toBe(400);
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);
  });

  it.each([
    ['no XML file', ''],
    ['an XML over 1 MB', new File([`<x>${'a'.repeat(1024 * 1024)}</x>`], 'nfe.xml', { type: 'text/xml' })],
    ['a file that is not XML', new File(['%PDF'], 'nfe.pdf', { type: 'application/pdf' })],
  ])('refuses %s', async (_label, xml) => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    const res = await upload(token, orderId, { xml });
    expect(res.status).toBe(400);
  });

  it.each([
    ['declared as another type', new File(['<x/>'], 'danfe.xml', { type: 'text/xml' })],
    ['declared as PDF but without the PDF header', new File(['<nfeProc/>'], 'danfe.pdf', { type: 'application/pdf' })],
  ])('refuses a DANFE that is not a PDF (%s)', async (_label, danfe) => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    const res = await upload(token, orderId, { danfe });
    expect(res.status).toBe(400);
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);
  });

  it('refuses an order that already has an AUTHORIZED document', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    await seedDocument(orderId, 'AUTHORIZED');

    const res = await upload(token, orderId);
    expect(res.status).toBe(409);
  });

  it('refuses while a provider emission is still in progress (PROCESSING could still be authorized)', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    await seedDocument(orderId, 'PROCESSING');

    const res = await upload(token, orderId);
    expect(res.status).toBe(409);
  });

  it('refuses a chave another order already has from Dados Jah, and leaves that order\'s files alone', async () => {
    const token = await adminToken();
    const owner = await seedPaidOrder();
    await db.orm.public.FiscalDocument.create({
      id: crypto.randomUUID(),
      orderId: owner,
      ref: `pedido-${owner}`,
      status: 'AUTHORIZED',
      chave: NFE_PROC_CHAVE,
      xmlS3Key: `nfe/${NFE_PROC_CHAVE}.xml`,
      authorizedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const orderId = await seedPaidOrder();

    let res: Response | undefined;
    const put = await recordingCalls(S3Service, 'putObject', async () => {
      res = await upload(token, orderId);
    });

    expect(res!.status).toBe(409);
    expect(put).toHaveLength(0);
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(0);
  });

  it('stores the uploaded XML byte for byte (its signature covers the original bytes)', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    const original = Buffer.from(
      nfeProcXml().replace('encoding="UTF-8"', 'encoding="ISO-8859-1"').replace('Maria Silva', 'João da Conceição'),
      'latin1',
    );

    let res: Response | undefined;
    const put = await recordingCalls(S3Service, 'putObject', async () => {
      res = await upload(token, orderId, { xml: new File([new Uint8Array(original)], 'nfe.xml', { type: 'text/xml' }) });
    });

    expect(res!.status).toBe(201);
    const [, storedXml, , options] = put.find(([key]) => key === `nfe/${NFE_PROC_CHAVE}.xml`)!;
    expect(Buffer.compare(storedXml as Buffer, original)).not.toBe(0);
    expect((options as { metadata?: Record<string, string> })?.metadata?.['key-version']).toBe('v1');
    const decrypted = await FiscalService.readEncryptedFile(`nfe/${NFE_PROC_CHAVE}.xml`);
    expect(Buffer.compare(decrypted, original)).toBe(0);
  });

  it('supersedes an error document', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    const errorDocId = await seedDocument(orderId, 'ERROR');

    const res = await upload(token, orderId);
    expect(res.status).toBe(201);

    const manual = await db.orm.public.FiscalDocument.where({ ref: `manual-${NFE_PROC_CHAVE}` }).first();
    const old = await db.orm.public.FiscalDocument.where({ id: errorDocId }).first();
    expect(old?.supersededById).toBe(manual?.id);
  });

  it('refuses an unpaid order', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder('AWAITING_PAYMENT');

    const res = await upload(token, orderId);
    expect(res.status).toBe(409);
  });
});

describe('A MANUAL NF-e never goes through the provider (DB integration)', () => {
  it('the cancel route refuses it, pointing to the emitter, without calling the provider', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);

    let res: Response | undefined;
    const cancel = await recordingCalls(DadosJahService, 'cancel', async () => {
      res = await nfeDELETE(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe`, {
        method: 'DELETE',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ justificativa: 'Pedido cancelado pelo comprador.' }),
      }),
      { params: Promise.resolve({ id: orderId }) },
      );
    });

    expect(res!.status).toBe(409);
    expect((await res!.json()).error).toContain('emissor');
    expect(cancel).toHaveLength(0);
  });

  it('reconcile never consults the provider for it', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);

    const consult = await recordingCalls(DadosJahService, 'consult', () =>
      FiscalService.reconcile(`manual-${NFE_PROC_CHAVE}`),
    );
    expect(consult).toHaveLength(0);
  });
});

/** A second valid chave: same store/series, another número. */
const OTHER_CHAVE = '35261011222333000181550010000000111123456781';

function replace(token: string, orderId: string, files: { xml?: string; danfe?: File } = {}) {
  const form = new FormData();
  form.append('xml', new File([files.xml ?? nfeProcXml()], 'nfe.xml', { type: 'text/xml' }));
  form.append('danfe', files.danfe ?? pdf());
  return Promise.resolve(
    manualNfePUT(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/nfe/manual`, {
        method: 'PUT',
        headers: { cookie: `adminAccessToken=${token}` },
        body: form,
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

async function seedShipment(orderId: string, status: 'DRAFT' | 'LABEL_PURCHASED', superfreteOrderId: string | null = null): Promise<void> {
  await db.orm.public.Shipment.create({
    id: crypto.randomUUID(),
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status,
    superfreteOrderId,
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
}

describe('PUT /api/admin/orders/[id]/nfe/manual — Substituir NF-e (DB integration)', () => {
  it('with the same chave, replaces the stored files and keeps the document', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    const before = await db.orm.public.FiscalDocument.where({ orderId }).first();

    let res: Response | undefined;
    const put = await recordingCalls(S3Service, 'putObject', async () => {
      res = await replace(token, orderId);
    });

    expect(res!.status).toBe(200);
    const body = await res!.json();
    expect(body.previousChave).toBeNull();
    expect(body.data.id).toBe(before?.id);
    expect(put.map(([key]) => key)).toEqual([`nfe/${NFE_PROC_CHAVE}.xml`, `nfe/${NFE_PROC_CHAVE}.pdf`]);
    expect(await db.orm.public.FiscalDocument.where({ orderId }).all()).toHaveLength(1);
  });

  it('with another chave, a new MANUAL document supersedes the old one, and the old chave is returned', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    const old = await db.orm.public.FiscalDocument.where({ orderId }).first();

    const res = await replace(token, orderId, { xml: nfeProcXml({ chave: OTHER_CHAVE }), danfe: pdf(OTHER_CHAVE) });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.previousChave).toBe(NFE_PROC_CHAVE);
    expect(body.danfeChaveFound).toBe(true);
    const replaced = await db.orm.public.FiscalDocument.where({ id: old!.id }).first();
    const active = await db.orm.public.FiscalDocument.where({ ref: `manual-${OTHER_CHAVE}` }).first();
    expect(active).toEqual(expect.objectContaining({ status: 'AUTHORIZED', source: 'MANUAL', chave: OTHER_CHAVE }));
    expect(replaced?.supersededById).toBe(active?.id);
    await expect(FiscalService.chaveForOrder(orderId)).resolves.toBe(OTHER_CHAVE);
  });

  it('runs the same checks: a wrong XML changes nothing', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);

    const res = await replace(token, orderId, { xml: nfeProcXml({ chave: OTHER_CHAVE, cpf: '98765432100' }) });

    expect(res.status).toBe(400);
    const docs = await db.orm.public.FiscalDocument.where({ orderId }).all();
    expect(docs).toHaveLength(1);
    expect(docs[0].chave).toBe(NFE_PROC_CHAVE);
  });

  it('refuses to replace an NF-e authorized through Dados Jah', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    await seedDocument(orderId, 'AUTHORIZED');

    const res = await replace(token, orderId);
    expect(res.status).toBe(409);
  });

  it('refuses when there is no NF-e to replace', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();

    const res = await replace(token, orderId);
    expect(res.status).toBe(409);
  });

  it('still allows it while the shipment is only a draft', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    await seedShipment(orderId, 'DRAFT');

    expect((await replace(token, orderId)).status).toBe(200);
  });

  it('refuses once the shipment has a label (the chave is already on it)', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    await seedShipment(orderId, 'LABEL_PURCHASED');

    const res = await replace(token, orderId, { xml: nfeProcXml({ chave: OTHER_CHAVE }), danfe: pdf(OTHER_CHAVE) });
    expect(res.status).toBe(409);
    await expect(FiscalService.chaveForOrder(orderId)).resolves.toBe(NFE_PROC_CHAVE);
  });

  it('refuses while a paid label waits for confirmation', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    await seedShipment(orderId, 'DRAFT', `sf-${crypto.randomUUID()}`);

    const res = await replace(token, orderId, { xml: nfeProcXml({ chave: OTHER_CHAVE }), danfe: pdf(OTHER_CHAVE) });
    expect(res.status).toBe(409);
    await expect(FiscalService.chaveForOrder(orderId)).resolves.toBe(NFE_PROC_CHAVE);
  });

  it('refuses on a cancelled order', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'CANCELLED', updatedAt: new Date() });

    const res = await replace(token, orderId, { xml: nfeProcXml({ chave: OTHER_CHAVE }), danfe: pdf(OTHER_CHAVE) });
    expect(res.status).toBe(409);
    await expect(FiscalService.chaveForOrder(orderId)).resolves.toBe(NFE_PROC_CHAVE);
  });

  it('refuses once the order is SHIPPED', async () => {
    const token = await adminToken();
    const orderId = await seedPaidOrder();
    expect((await upload(token, orderId)).status).toBe(201);
    await db.orm.public.Order.where({ id: orderId }).update({ status: 'SHIPPED', updatedAt: new Date() });

    const res = await replace(token, orderId);
    expect(res.status).toBe(409);
  });
});
