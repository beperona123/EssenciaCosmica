import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { GET as listGET } from '@/app/api/orders/route';
import { GET as detailGET } from '@/app/api/orders/[id]/route';
import { testCategoryId } from './fixtures/category';

const PASSWORD = 'Sup3r-S3cret!';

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
  opts: { discount?: string; createdAt?: Date; promotions?: number } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  const createdAt = opts.createdAt ?? new Date();
  const productId = await seedSharedProduct();
  await db.orm.public.Order.create({
    id,
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '10',
    discount: opts.discount ?? '0',
    total: '110',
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
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId: id,
    status: 'AWAITING_PAYMENT',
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

  describe('danfeUrl — the nota fiscal reaches the buyer with the shipment (nfe-at-dispatch)', () => {
    const DANFE = 'https://provider.example.com/danfe.pdf';

    async function orderWithAuthorizedNfe(userId: string, status: 'SEPARATING' | 'SHIPPED'): Promise<string> {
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

    it('is withheld before the order ships, even with an authorized NF-e', async () => {
      const { userId, token } = await customer();
      const id = await orderWithAuthorizedNfe(userId, 'SEPARATING');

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

      const res = await detail(token, orderId);
      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.data.status).toBe('SHIPPED');
      expect(body.data.postedAt).toBeTruthy();
      expect(body.data.trackingCode).toBe('SFMOCK000000BR');
      expect(body.data.trackingUrl).toBe('https://superfrete.com/rastreio/SFMOCK000000BR');

      const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
      expect(history.some((h) => h.status === 'SEPARATING' && h.actor === 'system')).toBe(true);
      expect(history.some((h) => h.status === 'SHIPPED' && h.actor === 'system')).toBe(true);
    });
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
});
