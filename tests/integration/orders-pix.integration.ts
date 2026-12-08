import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import type { OrderStatus } from '@/lib/constants/order-status';
import { hashPassword } from '@/lib/auth/password';
import { POST as pixPOST } from '@/app/api/orders/[id]/pix/route';
import { POST as pixSimulatePOST } from '@/app/api/orders/[id]/pix/simulate/route';
import { POST as cancelPOST } from '@/app/api/orders/[id]/cancel/route';
import { testCategoryId } from './fixtures/category';
import { GENERIC_USER_MESSAGES } from '@/lib/errors';

const PASSWORD = 'Sup3r-S3cret!';
// Deliberately future timestamps: `OrderService.getForUser` (called by this
// route to check the order's current status) now runs `PaymentExpiryService`
// reconciliation as a side effect, which would auto-cancel an AWAITING_PAYMENT
// order whose stored `paymentExpiresAt` is already in the past — irrelevant to
// what these charge-creation/-persistence tests exercise. See
// `pix-expiry.integration.ts` for the reconciliation behavior itself.
const FUTURE_1 = new Date(Date.now() + 3_600_000).toISOString();
const FUTURE_2 = new Date(Date.now() + 7_200_000).toISOString();

// This suite exercises AbacatePayService through its real HTTP boundary
// (`global.fetch`) rather than mocking the module: the ESM integration-test
// config doesn't inject `jest` as an ambient global, so `jest.mock(...)` isn't
// available here (see tests/integration/__mocks__ for the module-mapper
// convention this repo uses instead — not applicable when a test needs
// per-case return values).
const originalFetch = global.fetch;
type FetchCall = { url: string; init: RequestInit };
let fetchCalls: FetchCall[] = [];

function mockAbacatePayResponse(data: unknown, ok = true): void {
  fetchCalls = [];
  global.fetch = (async (url: string, init: RequestInit) => {
    fetchCalls.push({ url, init });
    return {
      ok,
      json: async () => ({ success: ok, error: ok ? null : 'error', data }),
    } as Response;
  }) as typeof fetch;
}

afterEach(() => {
  global.fetch = originalFetch;
});

async function customer(): Promise<{ userId: string; token: string }> {
  const email = `buyer-pix-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  return { userId: user.id, token: accessToken };
}

async function seedProduct(name: string, category: string): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name,
    categoryId: await testCategoryId(category),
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
    stock: 100,
    updatedAt: new Date(),
  });
  return productId;
}

async function seedOrder(
  userId: string,
  status: OrderStatus = 'AWAITING_PAYMENT',
  total = '110.00',
  items: { productId: string; quantity: number }[] = [],
): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Order.create({
    id,
    userId,
    status,
    subtotal: '100',
    shipping: '10',
    discount: '0',
    total,
    updatedAt: new Date(),
  });
  await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId: id, status });
  for (const item of items) {
    await db.orm.public.OrderItem.create({
      id: crypto.randomUUID(),
      orderId: id,
      productId: item.productId,
      quantity: item.quantity,
      price: '50.00',
    });
  }
  return id;
}

function createPix(token: string, orderId: string) {
  return Promise.resolve(
    pixPOST(
      new NextRequest(`http://localhost/api/orders/${orderId}/pix`, {
        method: 'POST',
        headers: { cookie: `accessToken=${token}` },
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

function simulatePix(token: string, orderId: string, chargeId: string) {
  return Promise.resolve(
    pixSimulatePOST(
      new NextRequest(`http://localhost/api/orders/${orderId}/pix/simulate`, {
        method: 'POST',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ chargeId }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    ),
  );
}

describe('POST /api/orders/[id]/pix (DB integration)', () => {
  it('creates a real PIX charge for the caller\'s own AWAITING_PAYMENT order, with a description built from real order items', async () => {
    const { userId, token } = await customer();
    const productId = await seedProduct('Óleo de Sândalo Sagrado', 'Óleo');
    const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00', [{ productId, quantity: 2 }]);
    mockAbacatePayResponse({
      id: 'pix_1',
      status: 'PENDING',
      brCode: 'code',
      brCodeBase64: 'data:...',
      expiresAt: FUTURE_1,
      devMode: true,
      internalNote: 'must-not-leak',
    });

    const res = await createPix(token, orderId);
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = await res.json();
    expect(Object.keys(body.data).sort()).toEqual([
      'amount',
      'brCode',
      'brCodeBase64',
      'devMode',
      'expiresAt',
      'expiresInSeconds',
    ]);
    // The modal shows the amount and sizes its bar from the charge's lifetime.
    expect(body.data.amount).toBe(110);
    expect(body.data.expiresInSeconds).toBe(Number(process.env.PIX_EXPIRES_IN_SECONDS || 900));

    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe('https://api.abacatepay.com/v2/transparents/create');
    const sentBody = JSON.parse(fetchCalls[0].init.body as string);
    expect(sentBody.data.amount).toBe(11000); // R$110.00 in cents
    expect(sentBody.data.externalId).toBe(orderId);
    // Real catalog data, not a generic "Pedido #id" label — see OrderService.buildPixDescription.
    expect(sentBody.data.description).toBe('Óleo Óleo de Sândalo Sagrado 2x');

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.pixChargeId).toBe('pix_1');
    expect(new Date(order!.paymentExpiresAt!).toISOString()).toBe(FUTURE_1);
  });

  // user-facing-errors "Payment provider rejects a charge" / "Missing provider configuration at checkout".
  describe('when the charge cannot be created', () => {
    const originalError = console.error;
    beforeEach(() => {
      console.error = () => {};
    });
    afterEach(() => {
      console.error = originalError;
    });

    it('a provider error body reaches the buyer as supplier-free payment copy', async () => {
      const { userId, token } = await customer();
      const productId = await seedProduct('Óleo de Lavanda', 'Óleo');
      const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '50.00', [{ productId, quantity: 1 }]);
      global.fetch = (async () =>
        ({
          ok: false,
          json: async () => ({ success: false, error: 'SECRET_PROVIDER_TEXT: invalid taxId', data: null }),
        }) as Response) as typeof fetch;

      const res = await createPix(token, orderId);

      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({
        error: 'Não foi possível gerar o Pix agora. Tente novamente em instantes.',
        code: 'EXTERNAL_SERVICE_ERROR',
      });
    });

    it('a missing provider credential reaches the buyer as the generic message, with no setting name', async () => {
      const { userId, token } = await customer();
      const productId = await seedProduct('Óleo de Alecrim', 'Óleo');
      const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '50.00', [{ productId, quantity: 1 }]);
      const originalKey = process.env.ABACATEPAY_API_KEY;
      delete process.env.ABACATEPAY_API_KEY;
      try {
        const res = await createPix(token, orderId);

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body).toEqual({ error: GENERIC_USER_MESSAGES.INFRASTRUCTURE_ERROR, code: 'INFRASTRUCTURE_ERROR' });
        expect(JSON.stringify(body)).not.toContain('ABACATEPAY');
      } finally {
        process.env.ABACATEPAY_API_KEY = originalKey;
      }
    });
  });

  it('requests a 15-minute (900 s) expiry when PIX_EXPIRES_IN_SECONDS is unset', async () => {
    const original = process.env.PIX_EXPIRES_IN_SECONDS;
    delete process.env.PIX_EXPIRES_IN_SECONDS;
    try {
      const { userId, token } = await customer();
      const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
      mockAbacatePayResponse({
        id: 'pix_ttl', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: FUTURE_1, devMode: true,
      });

      await createPix(token, orderId);

      expect(JSON.parse(fetchCalls[0].init.body as string).data.expiresIn).toBe(900);
    } finally {
      if (original === undefined) delete process.env.PIX_EXPIRES_IN_SECONDS;
      else process.env.PIX_EXPIRES_IN_SECONDS = original;
    }
  });

  it('passes a valid PIX_EXPIRES_IN_SECONDS override through', async () => {
    const original = process.env.PIX_EXPIRES_IN_SECONDS;
    process.env.PIX_EXPIRES_IN_SECONDS = '60';
    try {
      const { userId, token } = await customer();
      const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
      mockAbacatePayResponse({
        id: 'pix_ttl2', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: FUTURE_1, devMode: true,
      });

      await createPix(token, orderId);

      expect(JSON.parse(fetchCalls[0].init.body as string).data.expiresIn).toBe(60);
    } finally {
      if (original === undefined) delete process.env.PIX_EXPIRES_IN_SECONDS;
      else process.env.PIX_EXPIRES_IN_SECONDS = original;
    }
  });

  it('stores the payment code with the charge', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
    mockAbacatePayResponse({
      id: 'pix_code', status: 'PENDING', brCode: 'code-123', brCodeBase64: 'data:image/png;base64,QR', expiresAt: FUTURE_1, devMode: true,
    });

    await createPix(token, orderId);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.pixBrCode).toBe('code-123');
    expect(order?.pixBrCodeBase64).toBe('data:image/png;base64,QR');
  });

  it('reopening returns the same stored charge without calling AbacatePay or moving the deadline', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
    mockAbacatePayResponse({
      id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:image/png;base64,QR', expiresAt: FUTURE_1, devMode: true,
    });
    const first = await (await createPix(token, orderId)).json();

    mockAbacatePayResponse({
      id: 'pix_2', status: 'PENDING', brCode: 'code2', brCodeBase64: 'data:...', expiresAt: FUTURE_2, devMode: true,
    });
    const res = await createPix(token, orderId);

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(fetchCalls).toHaveLength(0);
    const body = await res.json();
    expect(Object.keys(body.data).sort()).toEqual([
      'amount',
      'brCode',
      'brCodeBase64',
      'devMode',
      'expiresAt',
      'expiresInSeconds',
    ]);
    expect(body.data).toMatchObject({
      brCode: 'code',
      brCodeBase64: 'data:image/png;base64,QR',
    });
    expect(new Date(body.data.expiresAt).toISOString()).toBe(new Date(first.data.expiresAt).toISOString());
    expect(body.data.amount).toBe(110);
    expect(body.data.expiresInSeconds).toBe(Number(process.env.PIX_EXPIRES_IN_SECONDS || 900));

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.pixChargeId).toBe('pix_1');
    expect(new Date(order!.paymentExpiresAt!).toISOString()).toBe(FUTURE_1);
  });

  it('two concurrent first requests store one charge and both return it', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
    let n = 0;
    fetchCalls = [];
    global.fetch = (async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      n += 1;
      const id = `pix_race_${n}`;
      return {
        ok: true,
        json: async () => ({
          success: true,
          error: null,
          data: { id, status: 'PENDING', brCode: `code_${id}`, brCodeBase64: 'data:...', expiresAt: FUTURE_1, devMode: true },
        }),
      } as Response;
    }) as typeof fetch;

    const [a, b] = await Promise.all([createPix(token, orderId), createPix(token, orderId)]);
    const [bodyA, bodyB] = await Promise.all([a.json(), b.json()]);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.pixChargeId).toMatch(/^pix_race_[12]$/);
    expect(bodyA.data.brCode).toBe(order?.pixBrCode);
    expect(bodyB.data.brCode).toBe(order?.pixBrCode);
  });

  it('refuses to issue a new charge once the stored deadline has passed', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
    const past = new Date(Date.now() - 60_000).toISOString();
    await db.orm.public.Order.where({ id: orderId }).update({
      pixChargeId: 'pix_old',
      pixBrCode: 'code_old',
      pixBrCodeBase64: 'data:...',
      paymentExpiresAt: past,
    });
    // Expiry reconciliation asks AbacatePay for the charge status; it is still unpaid.
    mockAbacatePayResponse({ id: 'pix_old', status: 'EXPIRED', expiresAt: past });

    const res = await createPix(token, orderId);

    expect(res.status).toBe(409);
    expect(fetchCalls.some((c) => c.url.includes('/transparents/create'))).toBe(false);
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.pixChargeId).toBe('pix_old');
  });

  it('rejects charging an order that already moved past AWAITING_PAYMENT', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId, 'SEPARATING');
    mockAbacatePayResponse({});

    const res = await createPix(token, orderId);
    expect(res.status).toBe(409);
    expect(fetchCalls).toHaveLength(0);
  });

  it('rejects charging a PAYMENT_APPROVED order with ORDER_NOT_AWAITING_PAYMENT and no code', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId, 'PAYMENT_APPROVED');
    mockAbacatePayResponse({});

    const res = await createPix(token, orderId);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error?.code ?? body.code).toBe('ORDER_NOT_AWAITING_PAYMENT');
    expect(body.data).toBeUndefined();
    expect(fetchCalls).toHaveLength(0);
  });

  it('rejects creating a charge for another user\'s order', async () => {
    const owner = await customer();
    const stranger = await customer();
    const orderId = await seedOrder(owner.userId);

    const res = await createPix(stranger.token, orderId);
    expect(res.status).toBe(404);
  });
});

function setNodeEnv(value: string): void {
  Object.defineProperty(process.env, 'NODE_ENV', { value, configurable: true, writable: true });
}

describe('POST /api/orders/[id]/pix/simulate (DB integration)', () => {
  const originalEnv = process.env.NODE_ENV;
  const originalAppEnv = process.env.APP_ENV;
  afterEach(() => {
    setNodeEnv(originalEnv);
    process.env.APP_ENV = originalAppEnv;
  });

  /** An AWAITING_PAYMENT order that already has its own PIX charge, as after "Gerar PIX". */
  async function orderWithCharge(userId: string, chargeId = 'pix_own'): Promise<string> {
    const orderId = await seedOrder(userId);
    await db.orm.public.Order.where({ id: orderId }).update({ pixChargeId: chargeId });
    return orderId;
  }

  async function statusOf(orderId: string) {
    return (await db.orm.public.Order.where({ id: orderId }).first())?.status;
  }

  it('asks AbacatePay to simulate the order\'s own charge and leaves confirmation to the webhook', async () => {
    const { userId, token } = await customer();
    const orderId = await orderWithCharge(userId);
    mockAbacatePayResponse({ id: 'pix_own', status: 'PAID', expiresAt: FUTURE_1 });

    const res = await simulatePix(token, orderId, 'pix_own');

    expect(res.status).toBe(202);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe('https://api.abacatepay.com/v2/transparents/simulate-payment?id=pix_own');
    // Exactly as in production: only the provider's webhook (or the expiry backstop) confirms.
    expect(await statusOf(orderId)).toBe('AWAITING_PAYMENT');
  });

  it('always targets the order\'s own charge, never a charge id sent by the client', async () => {
    const { userId, token } = await customer();
    const orderId = await orderWithCharge(userId, 'pix_own');
    mockAbacatePayResponse({ id: 'pix_own', status: 'PAID', expiresAt: FUTURE_1 });

    const res = await simulatePix(token, orderId, 'pix_someone_else');

    expect(res.status).toBe(202);
    expect(fetchCalls[0].url).toBe('https://api.abacatepay.com/v2/transparents/simulate-payment?id=pix_own');
  });

  it('refuses an order that has no PIX charge yet, without calling AbacatePay', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId);
    mockAbacatePayResponse({});

    const res = await simulatePix(token, orderId, 'pix_1');

    expect(res.status).toBe(409);
    expect(fetchCalls).toHaveLength(0);
  });

  it('fails when AbacatePay does not report the charge as PAID, and changes nothing', async () => {
    const { userId, token } = await customer();
    const orderId = await orderWithCharge(userId);
    mockAbacatePayResponse({ id: 'pix_own', status: 'PENDING', expiresAt: FUTURE_1 });

    const res = await simulatePix(token, orderId, 'pix_own');

    expect(res.status).toBe(502);
    expect(await statusOf(orderId)).toBe('AWAITING_PAYMENT');
  });

  it('is refused with APP_ENV=production and changes no payment state', async () => {
    process.env.APP_ENV = 'production';
    const { userId, token } = await customer();
    const orderId = await orderWithCharge(userId);
    mockAbacatePayResponse({});

    const res = await simulatePix(token, orderId, 'pix_own');
    expect(res.status).toBe(403);
    expect(fetchCalls).toHaveLength(0);
    expect(await statusOf(orderId)).toBe('AWAITING_PAYMENT');
  });

  it('is allowed with APP_ENV=staging, even on a production build (NODE_ENV=production)', async () => {
    process.env.APP_ENV = 'staging';
    setNodeEnv('production');
    const { userId, token } = await customer();
    const orderId = await orderWithCharge(userId);
    mockAbacatePayResponse({ id: 'pix_own', status: 'PAID', expiresAt: FUTURE_1 });

    const res = await simulatePix(token, orderId, 'pix_own');
    expect(res.status).toBe(202);
    expect(fetchCalls[0].url).toBe('https://api.abacatepay.com/v2/transparents/simulate-payment?id=pix_own');
  });
});

describe('POST /api/orders/[id]/pix — client Idempotency-Key (payment-idempotency)', () => {
  function callPixWithKey(token: string, orderId: string, key?: string) {
    const headers: Record<string, string> = { cookie: `accessToken=${token}` };
    if (key !== undefined) headers['idempotency-key'] = key;
    return pixPOST(
      new NextRequest(`http://localhost/api/orders/${orderId}/pix`, {
        method: 'POST',
        headers,
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
  }

  it('replays the first Pix charge response on sequential and concurrent repeats with one gateway call', async () => {
    const { userId, token } = await customer();
    const orderId = await seedOrder(userId);
    const key = crypto.randomUUID();

    mockAbacatePayResponse({
      id: 'pix_idem_1',
      status: 'PENDING',
      brCode: 'br-idem-1',
      brCodeBase64: 'data:image/png;base64,idem1',
      expiresAt: FUTURE_1,
      devMode: true,
    });

    const concurrent = await Promise.all([
      callPixWithKey(token, orderId, key),
      callPixWithKey(token, orderId, key),
    ]);
    const statuses = concurrent.map((r) => r.status);
    expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(fetchCalls).toHaveLength(1);

    // Sequential replay returns the exact stored 201 response without calling AbacatePay again.
    const replay = await callPixWithKey(token, orderId, key);
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
    const replayJson = await replay.json();
    expect(replayJson.data.brCode).toBe('br-idem-1');
    expect(fetchCalls).toHaveLength(1);
  });

  it('refuses reusing the same Idempotency-Key for a different order with 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { userId, token } = await customer();
    const orderA = await seedOrder(userId);
    const orderB = await seedOrder(userId);
    const key = crypto.randomUUID();

    mockAbacatePayResponse({
      id: 'pix_idem_a',
      status: 'PENDING',
      brCode: 'br-idem-a',
      brCodeBase64: 'data:image/png;base64,idema',
      expiresAt: FUTURE_1,
      devMode: true,
    });

    const first = await callPixWithKey(token, orderA, key);
    expect(first.status).toBe(201);

    const second = await callPixWithKey(token, orderB, key);
    expect(second.status).toBe(409);
    expect((await second.json()).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(fetchCalls).toHaveLength(1);
  });
});

describe('POST /api/orders/[id]/pix — gateway outside transaction (fix-pix-charge-gateway-outside-transaction)', () => {
  function cancelOrder(token: string, orderId: string) {
    return Promise.resolve(
      cancelPOST(
        new NextRequest(`http://localhost/api/orders/${orderId}/cancel`, {
          method: 'POST',
          headers: { cookie: `accessToken=${token}` },
        }),
        { params: Promise.resolve({ id: orderId }) },
      ),
    );
  }

  async function seedOrderWithIdemKey(userId: string): Promise<{ orderId: string; pixIdempotencyKey: string }> {
    const orderId = await seedOrder(userId, 'AWAITING_PAYMENT', '110.00');
    const pixIdempotencyKey = crypto.randomUUID();
    await db.orm.public.Order.where({ id: orderId }).update({ pixIdempotencyKey });
    return { orderId, pixIdempotencyKey };
  }

  it('does not block a concurrent order cancellation while the gateway call is slow', async () => {
    const { userId, token } = await customer();
    const { orderId } = await seedOrderWithIdemKey(userId);

    let gatewayStarted!: () => void;
    const gatewayStartedPromise = new Promise<void>((resolve) => {
      gatewayStarted = resolve;
    });
    let releaseGateway!: () => void;
    const releaseGatewayPromise = new Promise<void>((resolve) => {
      releaseGateway = resolve;
    });

    fetchCalls = [];
    global.fetch = (async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      gatewayStarted();
      await releaseGatewayPromise;
      return {
        ok: true,
        json: async () => ({
          success: true,
          error: null,
          data: {
            id: 'pix_slow_1',
            status: 'PENDING',
            brCode: 'br-slow-1',
            brCodeBase64: 'data:image/png;base64,slow',
            expiresAt: FUTURE_1,
            devMode: true,
          },
        }),
      } as Response;
    }) as typeof fetch;

    const pixPromise = createPix(token, orderId);
    await gatewayStartedPromise;

    try {
      // If getOrCreate still held SELECT ... FOR UPDATE during the gateway call,
      // cancelOrder would block until releaseGateway() runs.
      const cancelOutcome = await Promise.race([
        cancelOrder(token, orderId),
        new Promise<'BLOCKED'>((resolve) => setTimeout(() => resolve('BLOCKED'), 1500)),
      ]);

      expect(cancelOutcome).not.toBe('BLOCKED');
      const cancelRes = cancelOutcome as Response;
      expect(cancelRes.status).toBe(200);
      expect((await cancelRes.json()).data.status).toBe('CANCELLED');
    } finally {
      releaseGateway();
    }

    const pixRes = await pixPromise;
    expect(pixRes.status).toBe(409);
    expect((await pixRes.json()).code).toBe('ORDER_NOT_AWAITING_PAYMENT');

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('CANCELLED');
    expect(order?.pixChargeId).toBeNull();
  });

  it('converges two concurrent getOrCreate calls on the same gateway charge via Idempotency-Key and stores exactly one', async () => {
    const { userId, token } = await customer();
    const { orderId, pixIdempotencyKey } = await seedOrderWithIdemKey(userId);

    // Simulate an idempotent gateway (returns the same charge for the same Idempotency-Key)
    // and synchronize both in-flight calls so they genuinely overlap outside any DB lock.
    const chargeByKey = new Map<string, { id: string; brCode: string }>();
    const sentKeys: (string | undefined)[] = [];
    let arrived = 0;
    let bothArrived!: () => void;
    const bothArrivedPromise = new Promise<void>((resolve) => {
      bothArrived = resolve;
    });

    fetchCalls = [];
    global.fetch = (async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      const headers = new Headers(init.headers);
      const key = headers.get('Idempotency-Key') ?? undefined;
      sentKeys.push(key);

      arrived += 1;
      if (arrived === 2) bothArrived();
      await Promise.race([bothArrivedPromise, new Promise((resolve) => setTimeout(resolve, 1000))]);

      const cacheKey = key ?? `no-key-${arrived}`;
      let entry = chargeByKey.get(cacheKey);
      if (!entry) {
        entry = { id: `pix_idem_${chargeByKey.size + 1}`, brCode: `br-idem-${chargeByKey.size + 1}` };
        chargeByKey.set(cacheKey, entry);
      }

      return {
        ok: true,
        json: async () => ({
          success: true,
          error: null,
          data: {
            id: entry.id,
            status: 'PENDING',
            brCode: entry.brCode,
            brCodeBase64: 'data:image/png;base64,idem',
            expiresAt: FUTURE_1,
            devMode: true,
          },
        }),
      } as Response;
    }) as typeof fetch;

    const [resA, resB] = await Promise.all([createPix(token, orderId), createPix(token, orderId)]);
    const [bodyA, bodyB] = await Promise.all([resA.json(), resB.json()]);

    expect([resA.status, resB.status].sort()).toEqual([200, 201]);
    expect(sentKeys.length).toBeGreaterThanOrEqual(1);
    expect(sentKeys.every((k) => k === pixIdempotencyKey)).toBe(true);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.pixChargeId).toBe('pix_idem_1');
    expect(bodyA.data.brCode).toBe('br-idem-1');
    expect(bodyB.data.brCode).toBe('br-idem-1');
  });

  it('recovers cleanly on retry when persistence fails after the gateway call succeeded', async () => {
    const { userId, token } = await customer();
    const { orderId, pixIdempotencyKey } = await seedOrderWithIdemKey(userId);

    const sentKeys: (string | null)[] = [];
    fetchCalls = [];
    global.fetch = (async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      sentKeys.push(new Headers(init.headers).get('Idempotency-Key'));
      return {
        ok: true,
        json: async () => ({
          success: true,
          error: null,
          data: {
            id: 'pix_retry_1',
            status: 'PENDING',
            brCode: 'br-retry-1',
            brCodeBase64: 'data:image/png;base64,retry',
            expiresAt: FUTURE_1,
            devMode: true,
          },
        }),
      } as Response;
    }) as typeof fetch;

    // Force a failure right at step 3 (the 2nd transaction of getOrCreate) after the gateway call succeeds.
    const originalTransaction = db.transaction.bind(db);
    let txCalls = 0;
    const originalError = console.error;
    console.error = () => {};
    (db as { transaction: typeof db.transaction }).transaction = (async (...args: Parameters<typeof db.transaction>) => {
      txCalls += 1;
      if (txCalls === 2) {
        throw new Error('simulated transient DB failure before step 3');
      }
      return originalTransaction(...args);
    }) as typeof db.transaction;

    try {
      const firstRes = await createPix(token, orderId);
      expect(firstRes.status).toBe(500);

      // Nothing persisted on the order after step 3 failed.
      const afterFailure = await db.orm.public.Order.where({ id: orderId }).first();
      expect(afterFailure?.pixChargeId).toBeNull();
    } finally {
      (db as { transaction: typeof db.transaction }).transaction = originalTransaction;
      console.error = originalError;
    }

    // Retry succeeds using the same outbound Idempotency-Key and persists the charge.
    const retryRes = await createPix(token, orderId);
    expect(retryRes.status).toBe(201);
    const retryBody = await retryRes.json();
    expect(retryBody.data.brCode).toBe('br-retry-1');

    expect(sentKeys).toEqual([pixIdempotencyKey, pixIdempotencyKey]);
    const afterRetry = await db.orm.public.Order.where({ id: orderId }).first();
    expect(afterRetry?.pixChargeId).toBe('pix_retry_1');
    expect(afterRetry?.pixBrCode).toBe('br-retry-1');
  });
});

