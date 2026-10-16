import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { POST as webhookPOST } from '@/app/api/webhooks/superfrete/route';
import type { OrderStatus } from '@/lib/constants/order-status';
import { buildSuperFreteWebhookEvent, signSuperFreteWebhookBody } from '@/services/shipping/devShipmentSimulator';

const SECRET = 'test-superfrete-webhook-secret';
const originalSecret = process.env.SUPERFRETE_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.SUPERFRETE_WEBHOOK_SECRET = SECRET;
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.SUPERFRETE_WEBHOOK_SECRET;
  else process.env.SUPERFRETE_WEBHOOK_SECRET = originalSecret;
});

async function seedOrderWithShipment(
  orderStatus: OrderStatus,
  shipmentOverrides: Record<string, unknown> = {},
): Promise<{ orderId: string; superfreteOrderId: string }> {
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-webhook-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  const orderId = crypto.randomUUID();
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: orderStatus,
    subtotal: '100',
    shipping: '10',
    discount: '0',
    total: '110',
    updatedAt: new Date(),
  });
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId,
    status: orderStatus,
    actor: 'gateway',
  });

  const superfreteOrderId = `sf-${crypto.randomUUID()}`;
  await db.orm.public.Shipment.create({
    id: crypto.randomUUID(),
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: 'LABEL_PURCHASED',
    superfreteOrderId,
    toName: 'Cliente Teste',
    toCep: '20040020',
    toStreet: 'Av. Rio Branco',
    toNumber: '100',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...shipmentOverrides,
  });

  return { orderId, superfreteOrderId };
}

function sign(body: string, secret = SECRET): string {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

function call(bodyObj: unknown, signature?: string) {
  const body = JSON.stringify(bodyObj);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (signature !== undefined) headers['x-me-signature'] = signature;
  return Promise.resolve(
    webhookPOST(
      new NextRequest('http://localhost/api/webhooks/superfrete', {
        method: 'POST',
        headers,
        body,
      }),
    ),
  );
}

function postedEvent(superfreteOrderId: string, overrides: Record<string, unknown> = {}) {
  return {
    name: 'order.posted',
    data: {
      id: superfreteOrderId,
      status: 'posted',
      tracking: 'SF123456789BR',
      tracking_url: 'https://superfrete.com/rastreio/SF123456789BR',
      posted_at: '2026-09-17T12:00:00.000Z',
      ...overrides,
    },
  };
}

describe('POST /api/webhooks/superfrete (DB integration)', () => {
  it('fails closed when SUPERFRETE_WEBHOOK_SECRET is unset', async () => {
    delete process.env.SUPERFRETE_WEBHOOK_SECRET;
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    const event = postedEvent(superfreteOrderId);

    const res = await call(event, sign(JSON.stringify(event)));
    expect(res.status).toBe(500);
  });

  it('rejects a bad signature and writes nothing', async () => {
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    const event = postedEvent(superfreteOrderId);

    const res = await call(event, 'not-the-right-signature');
    expect(res.status).toBe(401);

    const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
    expect(shipment?.status).toBe('LABEL_PURCHASED');
    const events = await db.orm.public.ShipmentEvent.where({ shipmentId: shipment!.id }).all();
    expect(events).toEqual([]);
  });

  it('accepts a valid signature, appends a ShipmentEvent, applies the status, and advances the order to SHIPPED', async () => {
    const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    const event = postedEvent(superfreteOrderId);
    const body = JSON.stringify(event);

    const res = await call(event, sign(body));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);

    const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
    expect(shipment?.status).toBe('POSTED');
    expect(shipment?.postedAt).toBeTruthy();

    const events = await db.orm.public.ShipmentEvent.where({ shipmentId: shipment!.id }).all();
    expect(events).toHaveLength(1);
    expect(events[0]?.normalizedStatus).toBe('POSTED');
    expect(events[0]?.orderStatusApplied).toBe('SHIPPED');

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('SHIPPED');
    expect(order?.postedAt).toBeTruthy();

    const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
    expect(history.some((h) => h.status === 'SEPARATING' && h.actor === 'system')).toBe(true);
    expect(history.some((h) => h.status === 'SHIPPED' && h.actor === 'system')).toBe(true);
  });

  it('is idempotent — a duplicate delivery of the same event writes one row and applies once', async () => {
    const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    const event = postedEvent(superfreteOrderId);
    const body = JSON.stringify(event);
    const signature = sign(body);

    const first = await call(event, signature);
    expect(first.status).toBe(200);
    const second = await call(event, signature);
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson.duplicate).toBe(true);

    const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
    const events = await db.orm.public.ShipmentEvent.where({ shipmentId: shipment!.id }).all();
    expect(events).toHaveLength(1);

    const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
    expect(history.filter((h) => h.status === 'SHIPPED')).toHaveLength(1);
  });

  it('acknowledges an event for an unknown superfreteOrderId (and no matching tag) without writing anything', async () => {
    const event = postedEvent(`unknown-${crypto.randomUUID()}`);
    const body = JSON.stringify(event);

    const res = await call(event, sign(body));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ignored).toBe(true);
  });

  it('resolves the shipment via a tag carrying the orderId when superfreteOrderId is unset on the shipment', async () => {
    const { orderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { superfreteOrderId: null });
    const event = postedEvent(`sf-tagged-${crypto.randomUUID()}`, { tags: [{ tag: orderId }] });
    const body = JSON.stringify(event);

    const res = await call(event, sign(body));
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('SHIPPED');
  });

  describe('buildSuperFreteWebhookEvent & signSuperFreteWebhookBody', () => {
    it('builds and signs a valid event accepted by the route to advance order to SHIPPED', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = buildSuperFreteWebhookEvent({
        name: 'order.posted',
        superfreteOrderId,
        tracking: 'SF999888777BR',
        tags: [{ tag: orderId }],
      });
      const body = JSON.stringify(event);
      const signature = signSuperFreteWebhookBody(body);

      const res = await call(event, signature);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.ok).toBe(true);

      const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      expect(shipment?.status).toBe('POSTED');

      const order = await db.orm.public.Order.where({ id: orderId }).first();
      expect(order?.status).toBe('SHIPPED');
    });

    it('rejects an event signed with an invalid secret with 401', async () => {
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = buildSuperFreteWebhookEvent({
        name: 'order.posted',
        superfreteOrderId,
      });
      const body = JSON.stringify(event);
      const badSignature = signSuperFreteWebhookBody(body, 'wrong-secret');

      const res = await call(event, badSignature);
      expect(res.status).toBe(401);
    });
  });
});

