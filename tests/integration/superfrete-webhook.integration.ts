import { jest } from '@jest/globals';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { POST as webhookPOST } from '@/app/api/webhooks/superfrete/route';
import type { OrderStatus } from '@/lib/constants/order-status';
import { ShipmentService, buildShipmentEventDedupeKey } from '@/services/shipping/shipment.service';
import { OrderService } from '@/services/orders/order.service';
import { SuperFreteService } from '@/services/shipping/superfrete.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';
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

/** `data.tags` as SuperFrete sends it: an index-keyed object, the order id in `value`. */
function orderTag(orderId: string) {
  return { 0: { name: 'order_id', url: 'https://example.test/admin/orders/1', value: orderId } };
}

/** The envelope captured from the SuperFrete sandbox on 2026-11-24 (ids replaced). */
function carrierEvent(event: string, superfreteOrderId: string, overrides: Record<string, unknown> = {}) {
  return {
    event,
    data: {
      id: superfreteOrderId,
      order_id: superfreteOrderId,
      protocol: null,
      status: event.replace('order.', ''),
      tracking: null,
      self_tracking: null,
      user_id: 'sf-user',
      tags: orderTag('order-of-another-store'),
      created_at: '2026-11-24T21:37:50.070Z',
      paid_at: '2026-11-24T21:41:49.835Z',
      generated_at: null,
      posted_at: null,
      delivered_at: null,
      canceled_at: null,
      expired_at: null,
      tracking_url: null,
      ...overrides,
    },
  };
}

function postedEvent(superfreteOrderId: string, overrides: Record<string, unknown> = {}) {
  return carrierEvent('order.posted', superfreteOrderId, {
    tracking: 'SF123456789BR',
    tracking_url: 'https://superfrete.com/rastreio/SF123456789BR',
    posted_at: '2026-09-17T12:00:00.000Z',
    ...overrides,
  });
}

function deliver(event: ReturnType<typeof carrierEvent>) {
  return call(event, sign(JSON.stringify(event)));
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

  it('SuperFrete generates the label by itself after order.released: the paid label can still be printed, and stays PRINTED', async () => {
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { status: 'DRAFT' });
    for (const name of ['order.released', 'order.generated']) {
      const event = carrierEvent(name, superfreteOrderId);
      expect((await call(event, sign(JSON.stringify(event)))).status).toBe(200);
    }
    const generated = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
    expect(generated).toMatchObject({ status: 'PRINTED', labelUrl: null });

    const printTag = jest.spyOn(SuperFreteService, 'printTag').mockResolvedValue({ url: 'https://superfrete.test/label.pdf', raw: {} });
    try {
      const results = await ShipmentService.printLabels([generated!.id]);

      expect(results).toEqual([{ shipmentId: generated!.id, ok: true, labelUrl: 'https://superfrete.test/label.pdf' }]);
      expect(printTag).toHaveBeenCalledWith([superfreteOrderId]);
      const printed = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      expect(printed).toMatchObject({ status: 'PRINTED', labelUrl: 'https://superfrete.test/label.pdf' });
    } finally {
      printTag.mockRestore();
    }
  });

  it('does not print a shipment already POSTED', async () => {
    const { superfreteOrderId } = await seedOrderWithShipment('SHIPPED', { status: 'POSTED' });
    const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
    const printTag = jest.spyOn(SuperFreteService, 'printTag').mockResolvedValue({ url: 'https://superfrete.test/label.pdf', raw: {} });
    try {
      const results = await ShipmentService.printLabels([shipment!.id]);

      expect(results).toEqual([expect.objectContaining({ ok: false, error: 'NOT_PRINTABLE' })]);
      expect(printTag).not.toHaveBeenCalled();
    } finally {
      printTag.mockRestore();
    }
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
    // Still open (the dispatch has not persisted the label it bought yet): the only state a tag may link.
    const { orderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { superfreteOrderId: null, status: 'DRAFT' });
    const event = postedEvent(`sf-tagged-${crypto.randomUUID()}`, { tags: orderTag(orderId) });
    const body = JSON.stringify(event);

    const res = await call(event, sign(body));
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('SHIPPED');
  });

  it('never links a label by tag to a shipment that is no longer open', async () => {
    // A shipment that lost its label (released) and was already purchased again elsewhere is not waiting for one.
    const { orderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { superfreteOrderId: null, status: 'LABEL_PURCHASED' });
    const label = `sf-late-${crypto.randomUUID()}`;

    const res = await deliver(postedEvent(label, { tags: orderTag(orderId) }));

    expect((await res.json()).ignored).toBe(true);
    const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
    expect(shipment?.superfreteOrderId).toBeNull();
    expect(shipment?.status).toBe('LABEL_PURCHASED');
    expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('PAYMENT_APPROVED');
  });

  it('links only one label when two different labels of the same order arrive at the same time', async () => {
    const { orderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { superfreteOrderId: null, status: 'DRAFT' });
    const labelA = `sf-a-${crypto.randomUUID()}`;
    const labelB = `sf-b-${crypto.randomUUID()}`;

    const [a, b] = await Promise.all([
      deliver(carrierEvent('order.released', labelA, { tags: orderTag(orderId) })),
      deliver(carrierEvent('order.released', labelB, { tags: orderTag(orderId) })),
    ]);

    const outcomes = [await a.json(), await b.json()];
    expect(outcomes.filter((o) => o.ok === true)).toHaveLength(1);
    expect(outcomes.filter((o) => o.ignored === true)).toHaveLength(1);
    const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
    expect([labelA, labelB]).toContain(shipment?.superfreteOrderId);
    const events = await db.orm.public.ShipmentEvent.where({ shipmentId: shipment!.id }).all();
    expect(events).toHaveLength(1);
  });

  it.each([
    ['order.released', 'LABEL_PURCHASED'],
    ['order.generated', 'PRINTED'],
    ['order.cancelled', 'CANCELLED'],
  ])('applies a captured %s event', async (name, status) => {
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');

    const res = await deliver(carrierEvent(name, superfreteOrderId));

    expect(await res.json()).toEqual({ ok: true });
    const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
    expect(shipment?.status).toBe(status);
    const events = await db.orm.public.ShipmentEvent.where({ shipmentId: shipment!.id }).all();
    expect(events.map((e) => [e.superfreteEvent, e.normalizedStatus])).toEqual([[name, status]]);
  });

  it('records order.created without changing the status', async () => {
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    const res = await deliver(carrierEvent('order.created', superfreteOrderId));
    expect(await res.json()).toEqual({ ok: true });
    expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('LABEL_PURCHASED');
  });

  it('keeps the furthest status when events arrive out of order', async () => {
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    await deliver(carrierEvent('order.generated', superfreteOrderId));
    await deliver(carrierEvent('order.released', superfreteOrderId));
    expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('PRINTED');
  });

  it('keeps the furthest status when events arrive at the same time', async () => {
    const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    await Promise.all(
      ['order.generated', 'order.posted', 'order.released', 'order.delivered'].map((name) =>
        deliver(carrierEvent(name, superfreteOrderId)),
      ),
    );
    expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('DELIVERED');
  });

  it("does not apply another label's event to a shipment already linked to its own label", async () => {
    const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
    const res = await deliver(carrierEvent('order.cancelled', `sf-other-${crypto.randomUUID()}`, { tags: orderTag(orderId) }));
    expect(await res.json()).toEqual({ ignored: true });
    expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('LABEL_PURCHASED');
  });

  it('does not cancel a draft that has no label yet because a discarded label was cancelled', async () => {
    const { orderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { superfreteOrderId: null, status: 'DRAFT' });
    const res = await deliver(carrierEvent('order.cancelled', `sf-old-${crypto.randomUUID()}`, { tags: orderTag(orderId) }));
    expect(await res.json()).toEqual({ ignored: true });
    expect((await db.orm.public.Shipment.where({ orderId }).first())?.status).toBe('DRAFT');
  });

  describe('the tracking code', () => {
    it('is saved from the event that carries it, with its URL', async () => {
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      expect(await db.orm.public.Shipment.where({ superfreteOrderId }).first()).toMatchObject({
        trackingCode: 'SF123456789BR',
        trackingUrl: 'https://superfrete.com/rastreio/SF123456789BR',
      });
    });

    it('is saved even when the event does not move the status', async () => {
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { status: 'POSTED' });
      await deliver(carrierEvent('order.generated', superfreteOrderId, { tracking: 'SF999BR' }));
      expect(await db.orm.public.Shipment.where({ superfreteOrderId }).first()).toMatchObject({ status: 'POSTED', trackingCode: 'SF999BR' });
    });

    it.each([null, ''])('never replaces a stored code with %j', async (empty) => {
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED', { trackingCode: 'KEEP1BR', trackingUrl: 'https://t.test/KEEP1BR' });
      await deliver(carrierEvent('order.posted', superfreteOrderId, { tracking: empty, tracking_url: empty }));
      expect(await db.orm.public.Shipment.where({ superfreteOrderId }).first()).toMatchObject({
        status: 'POSTED',
        trackingCode: 'KEEP1BR',
        trackingUrl: 'https://t.test/KEEP1BR',
      });
    });

    it('does not move updatedAt when the event repeats what is stored', async () => {
      const updatedAt = new Date(Date.now() - 5 * 60 * 1000);
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED', {
        status: 'DRAFT',
        updatedAt,
        trackingCode: 'KEEP1BR',
        trackingUrl: 'https://t.test/KEEP1BR',
      });
      await deliver(carrierEvent('order.created', superfreteOrderId, { tracking: 'KEEP1BR', tracking_url: 'https://t.test/KEEP1BR' }));
      const after = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      expect(new Date(String(after?.updatedAt)).getTime()).toBe(updatedAt.getTime());
    });

    it('is saved when it arrives on a duplicate of an event already applied', async () => {
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const first = carrierEvent('order.generated', superfreteOrderId);
      expect(await (await deliver(first)).json()).toEqual({ ok: true });

      const again = carrierEvent('order.generated', superfreteOrderId, { tracking: 'LATE1BR', tracking_url: 'https://t.test/LATE1BR' });
      expect(await (await deliver(again)).json()).toEqual({ duplicate: true });

      expect(await db.orm.public.Shipment.where({ superfreteOrderId }).first()).toMatchObject({
        status: 'PRINTED',
        trackingCode: 'LATE1BR',
        trackingUrl: 'https://t.test/LATE1BR',
      });
    });

    it("is not written by another label's event", async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(`sf-other-${crypto.randomUUID()}`, { tags: orderTag(orderId) }));
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.trackingCode).toBeNull();
    });
  });

  describe('a delivery whose processing failed after the event was stored', () => {
    afterEach(() => jest.restoreAllMocks());

    it('is applied when the provider retries it', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = postedEvent(superfreteOrderId);
      jest.spyOn(ShipmentService, 'applyCarrierEvent').mockRejectedValueOnce(new Error('db down'));

      expect((await deliver(event)).status).toBeGreaterThanOrEqual(500);
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('LABEL_PURCHASED');

      expect((await deliver(event)).status).toBe(200);
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('POSTED');
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
      expect(await db.orm.public.ShipmentEvent.where({ dedupeKey: buildShipmentEventDedupeKey({ superfreteOrderId, event: 'order.posted', timestamp: '2026-09-17T12:00:00.000Z', rawCode: 'posted' }) }).all()).toHaveLength(1);
    });

    it('finishes the order step a crash left undone, once', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = postedEvent(superfreteOrderId);
      jest.spyOn(OrderService, 'advanceOrderSystem').mockRejectedValueOnce(new Error('db down'));

      expect((await deliver(event)).status).toBeGreaterThanOrEqual(500);
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('POSTED');
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('PAYMENT_APPROVED');

      expect((await deliver(event)).status).toBe(200);
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('SHIPPED');
      const duplicate = await deliver(event);
      expect(await duplicate.json()).toEqual({ duplicate: true });
      const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
      expect(history.filter((h) => h.status === 'SHIPPED')).toHaveLength(1);
    });
  });

  describe('retries and simultaneous deliveries of one event', () => {
    let warn: jest.SpiedFunction<typeof console.warn>;
    beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
    afterEach(() => { jest.restoreAllMocks(); });

    const mails = () => warn.mock.calls.flat().filter((m) => String(m).includes('[email]')).map(String);
    const settle = () => new Promise((r) => setTimeout(r, 300));

    it('catches the order up to DELIVERED when a crashed POSTED is retried after the DELIVERED arrived', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      jest.spyOn(OrderService, 'advanceOrderSystem').mockRejectedValueOnce(new Error('db down'));
      expect((await deliver(postedEvent(superfreteOrderId))).status).toBeGreaterThanOrEqual(500);
      await deliver(carrierEvent('order.delivered', superfreteOrderId, { delivered_at: '2026-09-20T12:00:00.000Z' }));
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('PAYMENT_APPROVED');
      await settle();
      warn.mockClear();

      expect((await deliver(postedEvent(superfreteOrderId))).status).toBe(200);
      await settle();

      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('DELIVERED');
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('DELIVERED');
      const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
      for (const status of ['SEPARATING', 'SHIPPED', 'DELIVERED']) expect(history.filter((h) => h.status === status)).toHaveLength(1);
      expect(mails().some((m) => m.includes('a caminho'))).toBe(false);
    });

    it('keeps the posted dates of a shipment when its event is retried without a date', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = postedEvent(superfreteOrderId, { posted_at: null, created_at: '2026-09-17T12:00:00.000Z' });
      jest.spyOn(OrderService, 'advanceOrderSystem').mockRejectedValueOnce(new Error('db down'));
      await deliver(event);
      const first = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      await settle();
      await deliver(event);
      const second = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      const ms = (v: unknown) => new Date(String(v)).getTime();
      expect(first?.postedAt).toBeTruthy();
      expect(ms(second?.postedAt)).toBe(ms(first?.postedAt));
      expect(ms((await db.orm.public.Order.where({ id: orderId }).first())?.postedAt)).toBe(ms(first?.postedAt));
    });

    it('does not move a delivered shipment back when a crashed side status is retried', async () => {
      const { superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const undelivered = carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-18T12:00:00.000Z' });
      jest.spyOn(ShipmentService, 'applyCarrierEvent').mockRejectedValueOnce(new Error('db down'));
      expect((await deliver(undelivered)).status).toBeGreaterThanOrEqual(500);
      jest.restoreAllMocks();
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.delivered', superfreteOrderId));
      expect((await deliver(undelivered)).status).toBe(200);
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('DELIVERED');
    });

    it('lets an undelivered shipment be delivered afterwards, with its order (D19)', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-18T12:00:00.000Z' }));
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('UNDELIVERED');

      expect((await deliver(carrierEvent('order.delivered', superfreteOrderId, { delivered_at: '2026-09-20T12:00:00.000Z' }))).status).toBe(200);

      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('DELIVERED');
      expect((await db.orm.public.Order.where({ id: orderId }).first())?.status).toBe('DELIVERED');
    });

    it('applies a retried returned event to an undelivered shipment and raises its task once (D19)', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-18T12:00:00.000Z' }));
      const returned = carrierEvent('order.returned', superfreteOrderId, { created_at: '2026-09-19T12:00:00.000Z' });
      jest.spyOn(ShipmentService, 'applyCarrierEvent').mockRejectedValueOnce(new Error('db down'));
      expect((await deliver(returned)).status).toBeGreaterThanOrEqual(500);
      jest.restoreAllMocks();

      expect((await deliver(returned)).status).toBe(200);
      expect((await deliver(returned)).status).toBe(200);

      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('RETURNED');
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_RETURNED' }).all()).toHaveLength(1);
    });

    it.each([
      ['order.undelivered', 'undelivered'],
      ['order.expired', 'expired'],
    ])('does not move a delivered shipment to %s, and raises nothing (review round 3, D20)', async (name) => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.delivered', superfreteOrderId, { delivered_at: '2026-09-20T12:00:00.000Z' }));

      expect((await deliver(carrierEvent(name, superfreteOrderId, { created_at: '2026-09-21T12:00:00.000Z' }))).status).toBe(200);

      const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      expect(shipment?.status).toBe('DELIVERED');
      expect(shipment?.exceptionFlaggedAt ?? null).toBeNull();
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(0);
    });

    it('raises a new operator task when a genuinely new undelivered event arrives for an undelivered shipment (review round 3, D21)', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-18T12:00:00.000Z' }));
      const open = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION', status: 'OPEN' }).all();
      expect(open).toHaveLength(1);
      await db.orm.public.AdminTask.where({ id: open[0]!.id }).updateAll({ status: 'RESOLVED' });

      const again = carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-19T12:00:00.000Z' });
      expect((await deliver(again)).status).toBe(200);
      // The same delivery repeated is a duplicate: it raises nothing more.
      expect((await deliver(again)).status).toBe(200);

      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('UNDELIVERED');
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION', status: 'OPEN' }).all()).toHaveLength(1);
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(2);
    });

    it('does not raise a task again when the poll reads that the shipment is still undelivered after the admin resolved the first (review round 4, A)', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-18T12:00:00.000Z' }));
      const open = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION', status: 'OPEN' }).all();
      expect(open).toHaveLength(1);
      await db.orm.public.AdminTask.where({ id: open[0]!.id }).updateAll({ status: 'RESOLVED' });
      const flaggedAt = (await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.exceptionFlaggedAt;
      expect(flaggedAt).toBeTruthy();

      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({ id, status: 'undelivered', trackingCode: null, raw: { updated_at: '2026-09-19T12:00:00.000Z' } }));
      try {
        await ShipmentService.reconcileOpenShipments([orderId]);
      } finally {
        info.mockRestore();
      }

      const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      expect(shipment?.status).toBe('UNDELIVERED');
      expect(new Date(shipment?.exceptionFlaggedAt as string | Date).getTime()).toBe(new Date(flaggedAt as string | Date).getTime());
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(1);
    });

    it('raises the exception for an undelivered webhook that reaches a cancelled shipment, and stays silent for a delivered one (review round 4, B)', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      await deliver(postedEvent(superfreteOrderId));
      await deliver(carrierEvent('order.cancelled', superfreteOrderId, { canceled_at: '2026-09-18T12:00:00.000Z' }));
      const [first] = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION', status: 'OPEN' }).all();
      await db.orm.public.AdminTask.where({ id: first!.id }).updateAll({ status: 'RESOLVED' });

      const late = carrierEvent('order.undelivered', superfreteOrderId, { created_at: '2026-09-19T12:00:00.000Z' });
      expect((await deliver(late)).status).toBe(200);
      expect((await deliver(late)).status).toBe(200); // the same delivery again is a duplicate

      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('CANCELLED');
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION', status: 'OPEN' }).all()).toHaveLength(1);
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(2);
    });

    it('applies two simultaneous deliveries of the same event once', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = postedEvent(superfreteOrderId);
      await Promise.all([deliver(event), deliver(event), deliver(event)]);
      await settle();
      const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
      for (const status of ['SEPARATING', 'SHIPPED']) expect(history.filter((h) => h.status === status)).toHaveLength(1);
      const subjects = mails();
      expect(new Set(subjects).size).toBe(subjects.length);
    });

    it('raises one operator task for two simultaneous deliveries of a side status', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = carrierEvent('order.cancelled', superfreteOrderId, { canceled_at: '2026-09-18T12:00:00.000Z' });
      await Promise.all([deliver(event), deliver(event), deliver(event)]);
      const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all();
      expect(tasks).toHaveLength(1);
    });
  });

  describe('simultaneous retries of a half-applied side status', () => {
    afterEach(() => { jest.restoreAllMocks(); });

    /**
     * Holds every "is there an open task already?" read of `AdminTaskService.raise` until both retries have made it,
     * so both decide "none yet" before either inserts: the one interleaving a find-then-create cannot survive.
     */
    function holdOpenTaskReadsUntilBothArrive() {
      const AdminTask = db.orm.public.AdminTask;
      const realWhere = AdminTask.where.bind(AdminTask);
      let arrived = 0;
      let release: () => void = () => {};
      const bothArrived = new Promise<void>((resolve) => { release = resolve; });
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, 1500));
      jest.spyOn(AdminTask, 'where').mockImplementation(((...args: Parameters<typeof AdminTask.where>) => {
        const query = realWhere(...args);
        const first = query.first.bind(query);
        query.first = (async (...firstArgs: Parameters<typeof first>) => {
          const found = await first(...firstArgs);
          if (++arrived >= 2) release();
          await Promise.race([bothArrived, timeout]);
          return found;
        }) as typeof query.first;
        return query;
      }) as typeof AdminTask.where);
    }

    it('raises one operator task when both retries find the status already written', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = carrierEvent('order.cancelled', superfreteOrderId, { canceled_at: '2026-09-18T12:00:00.000Z' });
      // The first delivery crashes after the status was claimed, before the task: stored, written, not applied.
      jest.spyOn(AdminTaskService, 'raise').mockRejectedValueOnce(new Error('db down'));
      expect((await deliver(event)).status).toBeGreaterThanOrEqual(500);
      expect((await db.orm.public.Shipment.where({ superfreteOrderId }).first())?.status).toBe('CANCELLED');
      expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(0);

      holdOpenTaskReadsUntilBothArrive();
      const [a, b] = await Promise.all([deliver(event), deliver(event)]);
      expect([a.status, b.status]).toEqual([200, 200]);

      const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION', status: 'OPEN' }).all();
      expect(tasks).toHaveLength(1);
    });
  });

  describe('ignored events are logged', () => {
    let warn: jest.SpiedFunction<typeof console.warn>;
    beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
    afterEach(() => warn.mockRestore());

    it('logs the failing field paths of an unparseable event, without payload values', async () => {
      const event = { name: 'order.posted', data: { id: 'sf-legacy', tracking: 'SECRET-TRACKING' } };
      const res = await call(event, sign(JSON.stringify(event)));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ignored: true });
      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).toContain('webhooks/superfrete');
      expect(logged).toMatch(/invalid fields: event\b/);
      expect(logged).not.toContain('SECRET-TRACKING');
    });

    it('logs an event that matches no shipment', async () => {
      // No digits: the log redactor masks long digit runs (a uuid sometimes holds one), which made this test flaky.
      const id = `unknown-${crypto.randomUUID().replace(/\d/g, 'x')}`;
      await deliver(postedEvent(id));
      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).toContain('order.posted');
      expect(logged).toContain(id);
    });
  });

  describe('buildSuperFreteWebhookEvent & signSuperFreteWebhookBody', () => {
    it('builds and signs a valid event accepted by the route to advance order to SHIPPED', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = buildSuperFreteWebhookEvent({
        name: 'order.posted',
        superfreteOrderId,
        tracking: 'SF999888777BR',
        orderId,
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

  describe('concurrent duplicate webhook delivery (payment-idempotency)', () => {
    it('deduplicates simultaneous deliveries of the same posted event to one ShipmentEvent and one SHIPPED transition', async () => {
      const { orderId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');
      const event = postedEvent(superfreteOrderId);

      const responses = await Promise.all([deliver(event), deliver(event), deliver(event)]);
      expect(responses.every((r) => r.status === 200)).toBe(true);

      const shipment = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      expect(shipment?.status).toBe('POSTED');
      const events = await db.orm.public.ShipmentEvent.where({ shipmentId: shipment!.id }).all();
      expect(events).toHaveLength(1);

      const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
      expect(history.filter((h) => h.status === 'SHIPPED')).toHaveLength(1);
    });
  });
});

