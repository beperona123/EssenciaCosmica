import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { GET as listGET } from '@/app/api/orders/route';
import { GET as detailGET } from '@/app/api/orders/[id]/route';
import { jest } from '@jest/globals';
import { SuperFreteService } from '@/services/shipping/superfrete.service';
import { OrderService } from '@/services/orders/order.service';
import type { OrderStatus } from '@/lib/constants/order-status';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';

const EXPECTED_LIST_KEYS = [
  'cancellationReason',
  'cancelledAt',
  'createdAt',
  'discount',
  'id',
  'orderItems',
  'paymentExpiresAt',
  'promotions',
  'recreatedFromOrderId',
  'replacedByOrderId',
  'shipping',
  'shippingAddress',
  'status',
  'subtotal',
  'total',
  'trackingCode',
  'trackingUrl',
].sort();

const EXPECTED_DETAIL_KEYS = [
  ...EXPECTED_LIST_KEYS,
  'danfeUrl',
  'statusHistory',
].sort();

const EXPECTED_ITEM_KEYS = [
  'price',
  'productCategory',
  'productId',
  'productName',
  'quantity',
].sort();

const EXPECTED_PROMOTION_KEYS = [
  'appliedAmount',
  'code',
  'discountType',
  'id',
  'name',
  'value',
].sort();

const EXPECTED_ADDRESS_KEYS = [
  'cep',
  'city',
  'complement',
  'district',
  'number',
  'state',
  'street',
].sort();

const EXPECTED_HISTORY_KEYS = [
  'createdAt',
  'status',
].sort();

const DROPPED_COLUMNS = [
  'userId',
  'pixChargeId',
  'pixBrCode',
  'pixBrCodeBase64',
  'shippingQuoteId',
  'manualHandlingRequired',
  'paidViaRecreation',
  'freightEstimated',
  'postedAt',
  'updatedAt',
];

async function adminUser(): Promise<{ id: string }> {
  const email = `admin-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Admin Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  return { id: user.id };
}

async function customer(): Promise<{ userId: string; token: string }> {
  const email = `buyer-read-${crypto.randomUUID()}@test.com`;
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

let sharedProductId: string | null = null;
async function seedSharedProduct(): Promise<string> {
  if (sharedProductId) return sharedProductId;
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name: 'Óleo Teste',
    // A name distinct from every other fixture's, so `productCategory` below
    // can only have come through the Product → Category relation.
    categoryId: await testCategoryId('Óleo Ritual'),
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
  sharedProductId = id;
  return id;
}

async function seedOrder(
  userId: string,
  opts: {
    discount?: string;
    createdAt?: Date;
    promotions?: number;
    shippingAddress?: boolean;
    status?: OrderStatus;
    pixBrCode?: string;
    pixBrCodeBase64?: string;
  } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  const createdAt = opts.createdAt ?? new Date();
  const status = opts.status ?? 'AWAITING_PAYMENT';
  const productId = await seedSharedProduct();
  await db.orm.public.Order.create({
    id,
    userId,
    status,
    subtotal: '100',
    shipping: '10',
    discount: opts.discount ?? '0',
    total: '110',
    pixBrCode: opts.pixBrCode ?? null,
    pixBrCodeBase64: opts.pixBrCodeBase64 ?? null,
    createdAt,
    updatedAt: createdAt,
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId: id,
    productId,
    quantity: 1,
    price: '100',
  });
  for (let i = 0; i < (opts.promotions ?? 0); i++) {
    await db.orm.public.OrderPromotion.create({
      id: crypto.randomUUID(),
      orderId: id,
      promotionId: null,
      code: i === 0 ? 'PROMO' : null,
      name: `Promo ${i}`,
      discountType: 'FIXED',
      value: '5',
      targetType: 'CART_TOTAL',
      appliedAmount: '5',
      createdAt: new Date(createdAt.getTime() + i * 1000),
    });
  }
  if (opts.shippingAddress) {
    await db.orm.public.OrderShippingAddress.create({
      id: crypto.randomUUID(),
      orderId: id,
      recipientName: 'Nome Destinatário',
      recipientCpf: '12345678909',
      recipientPhone: '11999999999',
      cep: '01310100',
      street: 'Av. Paulista',
      number: '1000',
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      complement: 'Apto 101',
    });
  }
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId: id,
    status,
    createdAt,
  });
  return id;
}

function list(token: string, qs = '') {
  return Promise.resolve(
    listGET(
      new NextRequest(`http://localhost/api/orders${qs}`, {
        headers: token ? { cookie: `accessToken=${token}` } : {},
      }),
    ),
  );
}

function detail(token: string, id: string) {
  return Promise.resolve(
    detailGET(
      new NextRequest(`http://localhost/api/orders/${id}`, {
        headers: token ? { cookie: `accessToken=${token}` } : {},
      }),
      { params: Promise.resolve({ id }) },
    ),
  );
}

describe('GET /api/orders/[id] (DB integration)', () => {
  it('rejects an unauthenticated request', async () => {
    const res = await detail('', crypto.randomUUID());
    expect(res.status).toBe(401);
  });

  it('returns items, sorted history, and the promotion breakdown for the caller\'s own order', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId, { discount: '10.00', promotions: 2 });

    const res = await detail(token, id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.orderItems).toHaveLength(1);
    expect(body.data.orderItems[0].productName).toBe('Óleo Teste');
    expect(body.data.orderItems[0].productCategory).toBe('Óleo Ritual');
    expect(body.data.statusHistory).toHaveLength(1);
    expect(body.data.promotions).toHaveLength(2);
    expect(body.data.promotions[0].code).toBe('PROMO');
  });

  it('returns an empty promotion list and zero discount for an order with no promotions', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId);

    const res = await detail(token, id);
    const body = await res.json();
    expect(body.data.promotions).toEqual([]);
    expect(Number(body.data.discount)).toBe(0);
  });

  it('returns not-found for an order belonging to a different user', async () => {
    const owner = await customer();
    const stranger = await customer();
    const id = await seedOrder(owner.userId);

    const res = await detail(stranger.token, id);
    expect(res.status).toBe(404);
  });

  it('returns not-found for an unknown order id', async () => {
    const { token } = await customer();
    const res = await detail(token, crypto.randomUUID());
    expect(res.status).toBe(404);
  });

  describe('danfeUrl — available once NF-e is authorized for a paid order (fix-order-page-invoice-notice)', () => {
    const DANFE = 'https://provider.example.com/danfe.pdf';

    async function orderWithAuthorizedNfe(userId: string, status: 'AWAITING_PAYMENT' | 'SEPARATING' | 'SHIPPED'): Promise<string> {
      const id = await seedOrder(userId);
      await db.orm.public.Order.where({ id }).update({ status, updatedAt: new Date() });
      await db.orm.public.FiscalDocument.create({
        id: crypto.randomUUID(),
        orderId: id,
        ref: `pedido-${id}`,
        status: 'AUTHORIZED',
        chave: `chave-${id}`,
        danfeUrl: DANFE,
        authorizedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      return id;
    }

    it('exposes danfeUrl before dispatch once the paid order has an authorized NF-e', async () => {
      const { userId, token } = await customer();
      const id = await orderWithAuthorizedNfe(userId, 'SEPARATING');

      const body = await (await detail(token, id)).json();
      expect(body.data.danfeUrl).toBe(DANFE);
    });

    it('still withholds danfeUrl when the order is not paid', async () => {
      const { userId, token } = await customer();
      const id = await orderWithAuthorizedNfe(userId, 'AWAITING_PAYMENT');

      const body = await (await detail(token, id)).json();
      expect(body.data.danfeUrl).toBeNull();
    });

    it('links the authorized NF-e\'s DANFE once the order has shipped', async () => {
      const { userId, token } = await customer();
      const id = await orderWithAuthorizedNfe(userId, 'SHIPPED');

      const body = await (await detail(token, id)).json();
      expect(body.data.danfeUrl).toBe(DANFE);
    });
  });

  describe('lazy shipment-tracking reconcile (shipment-tracking)', () => {
    beforeAll(() => {
      process.env.MOCK_SUPERFRETE = '1';
    });
    afterAll(() => {
      delete process.env.MOCK_SUPERFRETE;
    });

    it('catches a missed "posted" webhook on read and advances the order to SHIPPED', async () => {
      const { userId, token } = await customer();
      const orderId = crypto.randomUUID();
      await db.orm.public.Order.create({
        id: orderId,
        userId,
        status: 'PAYMENT_APPROVED',
        subtotal: '100',
        shipping: '10',
        discount: '0',
        total: '110',
        updatedAt: new Date(),
      });
      await db.orm.public.OrderStatusHistory.create({
        id: crypto.randomUUID(),
        orderId,
        status: 'PAYMENT_APPROVED',
        actor: 'gateway',
      });
      await db.orm.public.Shipment.create({
        id: crypto.randomUUID(),
        orderId,
        sequence: 1,
        type: 'ORIGINAL',
        status: 'LABEL_PURCHASED',
        superfreteOrderId: `sf-${crypto.randomUUID()}`,
        trackingCode: 'SFMOCK000000BR',
        trackingUrl: 'https://superfrete.com/rastreio/SFMOCK000000BR',
        toName: 'Cliente Teste',
        toCep: '20040020',
        toStreet: 'Av. Rio Branco',
        toNumber: '100',
        toDistrict: 'Centro',
        toCity: 'Rio de Janeiro',
        toState: 'RJ',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // The mocked provider answers `released` after a checkout; this case is about a `posted` one.
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({ id, status: 'posted', trackingCode: 'SFMOCK000000BR', raw: {} }));
      let res: Response;
      try {
        res = await detail(token, orderId);
      } finally {
        info.mockRestore();
      }
      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.data.status).toBe('SHIPPED');
      const orderInDb = await db.orm.public.Order.where({ id: orderId }).first();
      expect(orderInDb?.postedAt).toBeTruthy();
      expect(body.data.trackingCode).toBe('SFMOCK000000BR');
      expect(body.data.trackingUrl).toBe('https://superfrete.com/rastreio/SFMOCK000000BR');

      const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
      expect(history.some((h) => h.status === 'SEPARATING' && h.actor === 'system')).toBe(true);
      expect(history.some((h) => h.status === 'SHIPPED' && h.actor === 'system')).toBe(true);
    });
  });

  it('returns exactly the spec keys for detail, items, promotions, shippingAddress, and statusHistory', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId, { discount: '10.00', promotions: 2, shippingAddress: true });

    const res = await detail(token, id);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(Object.keys(body.data).sort()).toEqual(EXPECTED_DETAIL_KEYS);
    expect(Object.keys(body.data.orderItems[0]).sort()).toEqual(EXPECTED_ITEM_KEYS);
    expect(Object.keys(body.data.promotions[0]).sort()).toEqual(EXPECTED_PROMOTION_KEYS);
    expect(Object.keys(body.data.shippingAddress).sort()).toEqual(EXPECTED_ADDRESS_KEYS);
    expect(Object.keys(body.data.statusHistory[0]).sort()).toEqual(EXPECTED_HISTORY_KEYS);
  });

  it('an order moved to SEPARATING through the admin status service has no actor and the admin id appears nowhere in the body', async () => {
    const { userId, token } = await customer();
    const admin = await adminUser();
    const id = await seedOrder(userId, { status: 'PAYMENT_APPROVED' });
    await OrderService.advanceStatus(id, 'SEPARATING', { actorUserId: admin.id });

    const res = await detail(token, id);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data.statusHistory.length).toBeGreaterThanOrEqual(2);
    for (const entry of body.data.statusHistory) {
      expect(Object.keys(entry).sort()).toEqual(EXPECTED_HISTORY_KEYS);
      expect(entry).not.toHaveProperty('actor');
      expect(entry).not.toHaveProperty('reason');
    }
    expect(JSON.stringify(body)).not.toContain(admin.id);
  });

  it('a PAYMENT_APPROVED order seeded with pixBrCode / pixBrCodeBase64 carries neither in detail', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId, {
      status: 'PAYMENT_APPROVED',
      pixBrCode: '00020126...BR.GOV.BCB.PIX...',
      pixBrCodeBase64: 'data:image/png;base64,iVBORw...',
    });

    const res = await detail(token, id);
    const body = await res.json();
    expect(body.data).not.toHaveProperty('pixBrCode');
    expect(body.data).not.toHaveProperty('pixBrCodeBase64');
  });

  it('an AWAITING_PAYMENT order detail carries no pix code or QR image', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId, {
      status: 'AWAITING_PAYMENT',
      pixBrCode: '00020126...BR.GOV.BCB.PIX...',
      pixBrCodeBase64: 'data:image/png;base64,iVBORw...',
    });

    const res = await detail(token, id);
    const body = await res.json();
    expect(body.data).not.toHaveProperty('pixBrCode');
    expect(body.data).not.toHaveProperty('pixBrCodeBase64');
  });

  it('does not expose any of the D2 dropped columns in detail', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId, { promotions: 1, shippingAddress: true });

    const res = await detail(token, id);
    const body = await res.json();

    for (const col of DROPPED_COLUMNS) {
      expect(body.data).not.toHaveProperty(col);
    }
    expect(body.data.orderItems[0]).not.toHaveProperty('id');
    expect(body.data.orderItems[0]).not.toHaveProperty('batchId');
    expect(body.data.promotions[0]).not.toHaveProperty('promotionId');
    expect(body.data.promotions[0]).not.toHaveProperty('targetType');
    expect(body.data.shippingAddress).not.toHaveProperty('recipientName');
    expect(body.data.shippingAddress).not.toHaveProperty('recipientCpf');
    expect(body.data.shippingAddress).not.toHaveProperty('recipientPhone');
    expect(body.data.statusHistory[0]).not.toHaveProperty('actor');
    expect(body.data.statusHistory[0]).not.toHaveProperty('reason');
    expect(body.data.statusHistory[0]).not.toHaveProperty('id');
    expect(body.data.statusHistory[0]).not.toHaveProperty('orderId');
  });

  it('sends Cache-Control: private, no-store on order detail success', async () => {
    const { userId, token } = await customer();
    const id = await seedOrder(userId);

    const res = await detail(token, id);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('GET /api/orders (DB integration)', () => {
  it('rejects an unauthenticated request', async () => {
    const res = await list('');
    expect(res.status).toBe(401);
  });

  it('paginates 25 orders newest-first with a total count', async () => {
    const { userId, token } = await customer();
    const base = new Date('2026-01-01T00:00:00Z');
    const ids: string[] = [];
    for (let i = 0; i < 25; i++) {
      ids.push(await seedOrder(userId, { createdAt: new Date(base.getTime() + i * 60_000) }));
    }
    const newestId = ids[ids.length - 1]!;
    const oldestId = ids[0]!;

    const page1 = await list(token).then((r) => r.json());
    expect(page1.total).toBe(25);
    expect(page1.data).toHaveLength(20);
    expect(page1.data[0].id).toBe(newestId);

    const page2 = await list(token, '?page=2').then((r) => r.json());
    expect(page2.data).toHaveLength(5);
    expect(page2.data[page2.data.length - 1].id).toBe(oldestId);
  });

  it('returns exactly the spec keys for each order in the list, its items, promotions, and shippingAddress', async () => {
    const { userId, token } = await customer();
    await seedOrder(userId, { promotions: 1, shippingAddress: true });

    const res = await list(token);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data).toHaveLength(1);
    const order = body.data[0];
    expect(Object.keys(order).sort()).toEqual(EXPECTED_LIST_KEYS);
    expect(Object.keys(order.orderItems[0]).sort()).toEqual(EXPECTED_ITEM_KEYS);
    expect(Object.keys(order.promotions[0]).sort()).toEqual(EXPECTED_PROMOTION_KEYS);
    expect(Object.keys(order.shippingAddress).sort()).toEqual(EXPECTED_ADDRESS_KEYS);
  });

  it('a PAYMENT_APPROVED order seeded with pixBrCode / pixBrCodeBase64 carries neither in the list', async () => {
    const { userId, token } = await customer();
    await seedOrder(userId, {
      status: 'PAYMENT_APPROVED',
      pixBrCode: '00020126...BR.GOV.BCB.PIX...',
      pixBrCodeBase64: 'data:image/png;base64,iVBORw...',
    });

    const res = await list(token);
    const body = await res.json();
    expect(body.data[0]).not.toHaveProperty('pixBrCode');
    expect(body.data[0]).not.toHaveProperty('pixBrCodeBase64');
  });

  it('does not expose any of the D2 dropped columns in the list', async () => {
    const { userId, token } = await customer();
    await seedOrder(userId, { promotions: 1, shippingAddress: true });

    const res = await list(token);
    const body = await res.json();
    const order = body.data[0];

    for (const col of DROPPED_COLUMNS) {
      expect(order).not.toHaveProperty(col);
    }
    expect(order.orderItems[0]).not.toHaveProperty('id');
    expect(order.orderItems[0]).not.toHaveProperty('batchId');
    expect(order.promotions[0]).not.toHaveProperty('promotionId');
    expect(order.promotions[0]).not.toHaveProperty('targetType');
    expect(order.shippingAddress).not.toHaveProperty('recipientName');
    expect(order.shippingAddress).not.toHaveProperty('recipientCpf');
    expect(order.shippingAddress).not.toHaveProperty('recipientPhone');
  });

  it('sends Cache-Control: private, no-store on order list success', async () => {
    const { userId, token } = await customer();
    await seedOrder(userId);

    const res = await list(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});
