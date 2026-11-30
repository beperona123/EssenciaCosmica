import { jest } from '@jest/globals';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { POST as webhookPOST } from '@/app/api/webhooks/superfrete/route';
import { buildSuperFreteWebhookEvent, signSuperFreteWebhookBody } from '@/services/shipping/devShipmentSimulator';
import { ExternalServiceError } from '@/lib/errors';
import { SuperFreteService } from '@/services/shipping/superfrete.service';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as dispatchPOST } from '@/app/api/admin/shipments/dispatch/route';
import { POST as printPOST } from '@/app/api/admin/shipments/[id]/print/route';
import { PATCH as packagePATCH } from '@/app/api/admin/shipments/[id]/packages/[packageId]/route';
import { POST as confirmPackagingPOST } from '@/app/api/admin/shipments/[id]/confirm-packaging/route';
import { GET as ordersGET } from '@/app/api/admin/orders/route';
import { update as updateStoreConfig, __resetCacheForTests } from '@/services/config/store-config.service';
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

// dispatch() now fails closed via assertConfigured() (see
// launch-readiness-seeding) — give it a complete, non-placeholder store
// configuration so it can actually pack/purchase. `setup.ts` truncates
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
  const email = `admin-shipdispatch-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Shipments Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

type SeedBatchStatus = 'ACTIVE' | 'PRE_SALE' | 'SOLD_OUT';

async function seedProductWithBatch(
  batchStatus: SeedBatchStatus = 'ACTIVE',
  launchDate: Date | null = null,
): Promise<{ productId: string; batchId: string }> {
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

  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    regularPrice: '50.00',
    status: batchStatus,
    launchDate,
    createdAt: new Date(),
  });

  return { productId, batchId };
}

/** A shipment ready to dispatch: PAYMENT_APPROVED order, an ACTIVE-batch item (or `batchStatus`), an authorized NF-e, and a DRAFT shipment with one package. */
async function seedDispatchableOrder(
  batchStatus: SeedBatchStatus = 'ACTIVE',
  launchDate: Date | null = null,
): Promise<{ orderId: string; shipmentId: string }> {
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-shipdispatch-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const { productId, batchId } = await seedProductWithBatch(batchStatus, launchDate);

  const orderId = crypto.randomUUID();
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
    batchId,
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

  await db.orm.public.FiscalDocument.create({
    id: crypto.randomUUID(),
    orderId,
    ref: `pedido-${orderId}`,
    status: 'AUTHORIZED',
    chave: `chave-${orderId}`,
    protocolo: `prot-${orderId}`,
    authorizedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const shipmentId = crypto.randomUUID();
  await db.orm.public.Shipment.create({
    id: shipmentId,
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: 'DRAFT',
    shippingQuoteId: quoteId,
    toName: 'Maria Silva',
    toCpf: '12345678909',
    toCep: '20040020',
    toStreet: 'Rua B',
    toNumber: '10',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    packagingConfirmedAt: new Date(),
    packagingConfirmedByUserId: 'seed',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await db.orm.public.ShipmentPackage.create({
    id: crypto.randomUUID(),
    shipmentId,
    sequence: 1,
    weightGrams: 500,
    // Within the Correios minimums (15 × 10 × 1 cm, `CORREIOS_BOUNDS`), like every box the
    // packer can pick: the mocked createCart now validates its input like the real one.
    heightMm: 200,
    widthMm: 200,
    lengthMm: 250,
    contentsJson: [{ productId, quantity: 2 }],
    createdAt: new Date(),
  });

  return { orderId, shipmentId };
}

function dispatch(token: string | null, shipmentIds: string[]) {
  return Promise.resolve(
    dispatchPOST(
      new NextRequest('http://localhost/api/admin/shipments/dispatch', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { cookie: `adminAccessToken=${token}` } : {}),
        },
        body: JSON.stringify({ shipmentIds }),
      }),
    ),
  );
}

function print(token: string | null, shipmentId: string) {
  return Promise.resolve(
    printPOST(
      new NextRequest(`http://localhost/api/admin/shipments/${shipmentId}/print`, {
        method: 'POST',
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
      }),
      { params: Promise.resolve({ id: shipmentId }) },
    ),
  );
}

describe('POST /api/admin/shipments/dispatch (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const res = await dispatch(null, [crypto.randomUUID()]);
    expect(res.status).toBe(401);
  });

  it('dispatches a batch of eligible shipments and returns per-shipment results', async () => {
    const token = await adminToken();
    const first = await seedDispatchableOrder();
    const second = await seedDispatchableOrder();

    const res = await dispatch(token, [first.shipmentId, second.shipmentId]);
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.data.every((r: { ok: boolean }) => r.ok)).toBe(true);

    const shipment1 = await db.orm.public.Shipment.where({ id: first.shipmentId }).first();
    // Paid and linked, but only SuperFrete's confirmation moves the status.
    expect(shipment1?.status).toBe('DRAFT');
    expect(shipment1?.generatedAt).toBeNull();
    expect(shipment1?.trackingCode).toBeTruthy();
    expect(shipment1?.superfreteOrderId).toBeTruthy();
  });

  it.each([
    ['order.released', 'LABEL_PURCHASED'],
    ['order.generated', 'PRINTED'],
    ['order.posted', 'POSTED'],
  ])('keeps the status a %s webhook applied while the label was being bought', async (event, expected) => {
    const originalSecret = process.env.SUPERFRETE_WEBHOOK_SECRET;
    process.env.SUPERFRETE_WEBHOOK_SECRET = 'race-secret';
    const token = await adminToken();
    const { orderId, shipmentId } = await seedDispatchableOrder();
    const realCheckout = SuperFreteService.checkout.bind(SuperFreteService);
    const checkout = jest.spyOn(SuperFreteService, 'checkout').mockImplementation(async (ids) => {
      const result = await realCheckout(ids);
      const payload = buildSuperFreteWebhookEvent({ name: event, superfreteOrderId: ids[0], orderId });
      const res = await webhookPOST(
        new NextRequest('http://localhost/api/webhooks/superfrete', {
          method: 'POST',
          headers: { 'x-me-signature': signSuperFreteWebhookBody(payload) },
          body: JSON.stringify(payload),
        }),
      );
      expect(await res.json()).toEqual({ ok: true });
      // Linked already: if the dispatch dies here, the paid label is not lost.
      const linked = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(linked?.superfreteOrderId).toBe(ids[0]);
      return result;
    });

    try {
      const body = await (await dispatch(token, [shipmentId])).json();
      expect(body.data).toEqual([expect.objectContaining({ shipmentId, ok: true })]);
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(shipment?.status).toBe(expected);
      expect(shipment?.trackingCode).toBeTruthy();
      expect(shipment?.dispatchIdempotencyKey).toBeTruthy();
    } finally {
      checkout.mockRestore();
      if (originalSecret === undefined) delete process.env.SUPERFRETE_WEBHOOK_SECRET;
      else process.env.SUPERFRETE_WEBHOOK_SECRET = originalSecret;
    }
  });

  it('pays once when the same shipment is dispatched twice at the same time', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();
    const checkout = jest.spyOn(SuperFreteService, 'checkout');
    try {
      const responses = await Promise.all([dispatch(token, [shipmentId]), dispatch(token, [shipmentId])]);
      for (const res of responses) {
        expect((await res.json()).data).toEqual([expect.objectContaining({ shipmentId, ok: true, awaitingConfirmation: true })]);
      }
      expect(checkout).toHaveBeenCalledTimes(1);
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(shipment?.superfreteOrderId).toBe(checkout.mock.calls[0]![0][0]);
    } finally {
      checkout.mockRestore();
    }
  });

  describe('the packaging is edited while the dispatch is creating the cart', () => {
    /** Holds `createCart` until `release()`, so the test decides what happens in the middle of the dispatch. */
    function gatedCreateCart() {
      let release!: () => void;
      let reached!: () => void;
      const reachedCart = new Promise<void>((resolve) => { reached = resolve; });
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const real = SuperFreteService.createCart.bind(SuperFreteService);
      const spy = jest.spyOn(SuperFreteService, 'createCart').mockImplementation(async (...args) => {
        reached();
        await gate;
        return real(...args);
      });
      return { spy, reachedCart, release };
    }

    function patchPackage(token: string, shipmentId: string, packageId: string, body: unknown) {
      return Promise.resolve(
        packagePATCH(
          new NextRequest(`http://localhost/api/admin/shipments/${shipmentId}/packages/${packageId}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json', cookie: `adminAccessToken=${token}` },
            body: JSON.stringify(body),
          }),
          { params: Promise.resolve({ id: shipmentId, packageId }) },
        ),
      );
    }

    function confirmPackaging(token: string, shipmentId: string) {
      return Promise.resolve(
        confirmPackagingPOST(
          new NextRequest(`http://localhost/api/admin/shipments/${shipmentId}/confirm-packaging`, {
            method: 'POST',
            headers: { cookie: `adminAccessToken=${token}` },
          }),
          { params: Promise.resolve({ id: shipmentId }) },
        ),
      );
    }

    it('does not link or pay a label made from packages that changed meanwhile', async () => {
      const token = await adminToken();
      const { shipmentId } = await seedDispatchableOrder();
      const pkg = await db.orm.public.ShipmentPackage.where({ shipmentId }).first();
      const { spy, reachedCart, release } = gatedCreateCart();
      const checkout = jest.spyOn(SuperFreteService, 'checkout');
      try {
        const dispatching = dispatch(token, [shipmentId]);
        await reachedCart;
        const patch = await patchPackage(token, shipmentId, pkg!.id, { weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200 });
        expect(patch.status).toBe(200);
        release();

        const [result] = (await (await dispatching).json()).data;

        expect(result).toMatchObject({ ok: false, error: 'PACKAGING_NOT_CONFIRMED' });
        expect(result.message).toBe('Confirme a embalagem antes de despachar o envio.');
        expect(checkout).not.toHaveBeenCalled();
        const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
        expect(shipment?.superfreteOrderId).toBeNull();
        expect(shipment?.packagingConfirmedAt).toBeNull();
      } finally {
        release();
        spy.mockRestore();
        checkout.mockRestore();
      }
    });

    it('does not link or pay a label made from packages that were edited and confirmed again meanwhile', async () => {
      const token = await adminToken();
      const { shipmentId } = await seedDispatchableOrder();
      const pkg = await db.orm.public.ShipmentPackage.where({ shipmentId }).first();
      const { spy, reachedCart, release } = gatedCreateCart();
      const checkout = jest.spyOn(SuperFreteService, 'checkout');
      try {
        const dispatching = dispatch(token, [shipmentId]);
        await reachedCart;
        expect((await patchPackage(token, shipmentId, pkg!.id, { weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200 })).status).toBe(200);
        expect((await confirmPackaging(token, shipmentId)).status).toBe(200);
        release();

        expect((await (await dispatching).json()).data[0]).toMatchObject({ ok: false, error: 'PACKAGING_NOT_CONFIRMED' });
        expect(checkout).not.toHaveBeenCalled();
        expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.superfreteOrderId).toBeNull();
      } finally {
        release();
        spy.mockRestore();
        checkout.mockRestore();
      }
    });

    it('still buys the label when the packaging did not change', async () => {
      const token = await adminToken();
      const { shipmentId } = await seedDispatchableOrder();
      const { spy, reachedCart, release } = gatedCreateCart();
      try {
        const dispatching = dispatch(token, [shipmentId]);
        await reachedCart;
        release();
        expect((await (await dispatching).json()).data[0]).toMatchObject({ ok: true, awaitingConfirmation: true });
      } finally {
        release();
        spy.mockRestore();
      }
    });
  });

  it('releases the reservation when SuperFrete refuses the payment, and a later dispatch buys the label', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();
    const checkout = jest.spyOn(SuperFreteService, 'checkout').mockRejectedValueOnce(
      new ExternalServiceError('recusado', { provider: { provider: 'SuperFrete', operation: 'checkout', status: 402 } }),
    );
    try {
      expect((await (await dispatch(token, [shipmentId])).json()).data[0]).toMatchObject({ ok: false, error: 'SHIPMENT_EXCEPTION' });
      const released = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(released?.superfreteOrderId).toBeNull();
      expect(released?.status).toBe('DRAFT');
      expect((await (await dispatch(token, [shipmentId])).json()).data[0]).toMatchObject({ ok: true, awaitingConfirmation: true });
      expect(checkout).toHaveBeenCalledTimes(2);
    } finally {
      checkout.mockRestore();
    }
  });

  it.each([
    ['no answer', undefined],
    ['a 500', 500],
    ['a 408', 408],
    ['a 409 (already bought)', 409],
  ])('keeps the reservation and never pays again after %s from the checkout', async (_label, status) => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();
    const checkout = jest.spyOn(SuperFreteService, 'checkout').mockRejectedValueOnce(
      new ExternalServiceError('falhou', { provider: { provider: 'SuperFrete', operation: 'checkout', status } }),
    );
    try {
      expect((await (await dispatch(token, [shipmentId])).json()).data[0]).toMatchObject({ ok: false, error: 'SHIPMENT_EXCEPTION' });
      expect((await db.orm.public.Shipment.where({ id: shipmentId }).first())?.superfreteOrderId).toBeTruthy();
      expect((await (await dispatch(token, [shipmentId])).json()).data[0]).toMatchObject({ ok: true, awaitingConfirmation: true });
      expect(checkout).toHaveBeenCalledTimes(1);
    } finally {
      checkout.mockRestore();
    }
  });

  describe('a carrier refusal is explained in plain language and recorded for the owner (fix-dispatch-error-capture)', () => {
    const PII_BODY = JSON.stringify({ error: 'Nota fiscal 99 invalida', cpf: '123.456.789-09', email: 'maria@example.com', auth: 'Bearer abc123def' });
    const LEAK = /123\.456\.789-09|maria@example\.com|abc123def|Nota fiscal 99|\b400\b/;

    it('shows the admin a fixed sentence, logs status 400 and the redacted excerpt, and keeps one open task on a repeat', async () => {
      delete process.env.MOCK_SUPERFRETE;
      const token = await adminToken();
      const { shipmentId } = await seedDispatchableOrder();
      const realFetch = globalThis.fetch;
      const json = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'application/json' } });
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith('/user')) return json(200, JSON.stringify({ balance: '999.99', limits: { shipments_available: 5 } }));
        if (url.endsWith('/cart')) return json(200, JSON.stringify({ id: 'cart-400', price: '12.50' }));
        if (url.endsWith('/checkout')) return json(400, PII_BODY);
        return realFetch(input, init);
      });
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const res = await dispatch(token, [shipmentId]);
        const body = await res.text();
        const first = JSON.parse(body).data[0];
        expect(first).toMatchObject({ ok: false, error: 'SHIPMENT_EXCEPTION' });
        expect(first.message).toMatch(/confira os dados do pedido e da nota fiscal/i);
        expect(body).not.toMatch(LEAK);

        const tasks = await db.orm.public.AdminTask.where({ shipmentId }).all();
        expect(tasks).toHaveLength(1);
        expect(JSON.stringify(tasks)).not.toMatch(LEAK);
        expect(tasks[0]?.detail).toBe(first.message);

        const logged = JSON.stringify(errorSpy.mock.calls);
        expect(logged).toContain('400');
        expect(logged).toContain('Nota fiscal 99');
        expect(logged).not.toMatch(/123\.456\.789-09|maria@example\.com|abc123def/);

        await dispatch(token, [shipmentId]);
        expect(await db.orm.public.AdminTask.where({ shipmentId, status: 'OPEN' }).all()).toHaveLength(1);
      } finally {
        errorSpy.mockRestore();
        fetchSpy.mockRestore();
        process.env.MOCK_SUPERFRETE = '1';
      }
    });
  });

  it('waits, without failing, when the checkout answers without a paid label', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();
    const checkout = jest.spyOn(SuperFreteService, 'checkout').mockResolvedValueOnce([]);
    try {
      expect((await (await dispatch(token, [shipmentId])).json()).data[0]).toMatchObject({ ok: true, awaitingConfirmation: true });
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(shipment?.status).toBe('DRAFT');
      expect(shipment?.superfreteOrderId).toBeTruthy();
    } finally {
      checkout.mockRestore();
    }
  });

  it('is idempotent on replay — a second dispatch call for a shipment waiting for confirmation is a no-op', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();

    await dispatch(token, [shipmentId]);
    const afterFirst = await db.orm.public.Shipment.where({ id: shipmentId }).first();

    const res2 = await dispatch(token, [shipmentId]);
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.data).toEqual([expect.objectContaining({ shipmentId, ok: true, awaitingConfirmation: true })]);

    const afterSecond = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(afterSecond?.superfreteOrderId).toBe(afterFirst?.superfreteOrderId);
    expect(afterSecond?.trackingCode).toBe(afterFirst?.trackingCode);
  });

  it('returns a blocked PRE_SALE_ITEM_PENDING result — not a thrown error — for an order with a still-pre-sale item', async () => {
    const token = await adminToken();
    const { shipmentId, orderId } = await seedDispatchableOrder('PRE_SALE');

    const res = await dispatch(token, [shipmentId]);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toEqual([
      expect.objectContaining({ shipmentId, ok: false, error: 'PRE_SALE_ITEM_PENDING', taskId: expect.any(String) }),
    ]);

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.status).toBe('DRAFT');

    const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'PRE_SALE_ITEM_PENDING' }).all();
    expect(tasks.length).toBeGreaterThanOrEqual(1);
  });

  it('dispatches an order whose batch sold out after launch (SOLD_OUT, date passed or none) — regression: it used to be stuck', async () => {
    const token = await adminToken();
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const afterLaunch = await seedDispatchableOrder('SOLD_OUT', past);
    const noDate = await seedDispatchableOrder('SOLD_OUT', null);

    const res = await dispatch(token, [afterLaunch.shipmentId, noDate.shipmentId]);
    expect(res.status).toBe(200);
    const body = await res.json();
    for (const r of body.data) {
      expect(r.error).not.toBe('PRE_SALE_ITEM_PENDING');
      expect(r.ok).toBe(true);
    }
  });

  it('holds an order whose pre-sale batch sold out before its launch date (SOLD_OUT, future date)', async () => {
    const token = await adminToken();
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const { shipmentId } = await seedDispatchableOrder('SOLD_OUT', future);

    const res = await dispatch(token, [shipmentId]);
    const body = await res.json();
    expect(body.data).toEqual([expect.objectContaining({ shipmentId, ok: false, error: 'PRE_SALE_ITEM_PENDING' })]);
  });
});

describe('POST /api/admin/shipments/[id]/print (DB integration)', () => {
  it('rejects a request with no admin token', async () => {
    const res = await print(null, crypto.randomUUID());
    expect(res.status).toBe(401);
  });

  it('prints a LABEL_PURCHASED shipment, storing the label URL and moving it to PRINTED', async () => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();
    await dispatch(token, [shipmentId]);
    expect((await (await print(token, shipmentId)).json()).data).toMatchObject({ ok: false, error: 'NOT_PRINTABLE' }); // not confirmed yet
    await db.orm.public.Shipment.where({ id: shipmentId }).update({ status: 'LABEL_PURCHASED' });

    const res = await print(token, shipmentId);
    if (res.status !== 200) console.log(await res.text());
    expect(res.status).toBe(200);

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.status).toBe('PRINTED');
    expect(shipment?.labelUrl).toBeTruthy();
  });

  it.each(['PRINTED', 'POSTED'] as const)('keeps a %s a webhook wrote while the label was being printed, and stores the label URL', async (status) => {
    const token = await adminToken();
    const { shipmentId } = await seedDispatchableOrder();
    await dispatch(token, [shipmentId]);
    await db.orm.public.Shipment.where({ id: shipmentId }).update({ status: 'LABEL_PURCHASED' });
    const printTag = jest.spyOn(SuperFreteService, 'printTag').mockImplementation(async () => {
      await db.orm.public.Shipment.where({ id: shipmentId }).update({ status });
      return { url: 'https://superfrete.test/label.pdf', raw: {} };
    });

    try {
      expect((await (await print(token, shipmentId)).json()).data).toMatchObject({ ok: true, labelUrl: 'https://superfrete.test/label.pdf' });
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      expect(shipment).toMatchObject({ status, labelUrl: 'https://superfrete.test/label.pdf' });
    } finally {
      printTag.mockRestore();
    }
  });
});

function listOrders(token: string, params: Record<string, string>) {
  const query = new URLSearchParams(params).toString();
  return Promise.resolve(
    ordersGET(
      new NextRequest(`http://localhost/api/admin/orders?${query}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    ),
  );
}

describe('GET /api/admin/orders?readyToDispatch=1 (DB integration)', () => {
  it('excludes an order with a still-pre-sale item, and includes it once the batch becomes ACTIVE', async () => {
    const token = await adminToken();
    const { orderId, batchId } = await (async () => {
      const seeded = await seedDispatchableOrder('PRE_SALE');
      const item = await db.orm.public.OrderItem.where({ orderId: seeded.orderId }).first();
      return { orderId: seeded.orderId, batchId: item!.batchId as string };
    })();

    const before = await listOrders(token, { readyToDispatch: '1', limit: '100' });
    const beforeBody = await before.json();
    expect(beforeBody.data.some((o: { id: string }) => o.id === orderId)).toBe(false);

    await db.orm.public.Batch.where({ id: batchId }).update({ status: 'ACTIVE' });

    const after = await listOrders(token, { readyToDispatch: '1', limit: '100' });
    const afterBody = await after.json();
    expect(afterBody.data.some((o: { id: string }) => o.id === orderId)).toBe(true);
  });

  it('lists an order whose batch sold out after launch, and keeps one sold out before its future launch date out', async () => {
    const token = await adminToken();
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const launched = await seedDispatchableOrder('SOLD_OUT', past);
    const held = await seedDispatchableOrder('SOLD_OUT', future);

    const res = await listOrders(token, { readyToDispatch: '1', limit: '100' });
    const ids = (await res.json()).data.map((o: { id: string }) => o.id);
    expect(ids).toContain(launched.orderId);
    expect(ids).not.toContain(held.orderId);
  });

  it('lists a fully-ready order with its shipmentId, for the bulk dispatch action', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedDispatchableOrder();

    const res = await listOrders(token, { readyToDispatch: '1', limit: '100' });
    const body = await res.json();
    const found = body.data.find((o: { id: string }) => o.id === orderId);
    expect(found).toBeTruthy();
    expect(found.shipmentId).toBe(shipmentId);
    expect(found.packagingConfirmed).toBe(true);
  });

  it('flags an order whose shipment packaging is not yet confirmed, while still listing it', async () => {
    const token = await adminToken();
    const { orderId, shipmentId } = await seedDispatchableOrder();
    await db.orm.public.Shipment.where({ id: shipmentId }).update({ packagingConfirmedAt: null, packagingConfirmedByUserId: null });

    const res = await listOrders(token, { readyToDispatch: '1', limit: '100' });
    const body = await res.json();
    const found = body.data.find((o: { id: string }) => o.id === orderId);
    expect(found).toBeTruthy();
    expect(found.packagingConfirmed).toBe(false);
  });
});
