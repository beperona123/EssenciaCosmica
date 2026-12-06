import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { POST as webhookPOST } from '@/app/api/webhooks/superfrete/route';
import { scheduleDevShipmentSimulation } from '@/services/shipping/devShipmentSimulator';
import type { OrderStatus } from '@/lib/constants/order-status';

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
  orderStatus: OrderStatus = 'PAYMENT_APPROVED',
): Promise<{ orderId: string; shipmentId: string; superfreteOrderId: string }> {
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `sim-user-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Simulação',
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

  const shipmentId = crypto.randomUUID();
  const superfreteOrderId = `sf-sim-${crypto.randomUUID()}`;
  await db.orm.public.Shipment.create({
    id: shipmentId,
    orderId,
    sequence: 1,
    type: 'ORIGINAL',
    status: 'LABEL_PURCHASED',
    superfreteOrderId,
    toName: 'Cliente Simulação',
    toCep: '20040020',
    toStreet: 'Av. Rio Branco',
    toNumber: '100',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return { orderId, shipmentId, superfreteOrderId };
}

describe('devShipmentSimulation (integration)', () => {
  it('runs simulation with stepMs: 0 through real webhook route to advance order and shipment to DELIVERED', async () => {
    const { orderId, shipmentId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');

    const handle = scheduleDevShipmentSimulation({
      shipmentId,
      superfreteOrderId,
      orderId,
      trackingCode: 'SF987654321BR',
      stepMs: 0,
      dispatcher: async (payload, signature) => {
        const body = JSON.stringify(payload);
        const req = new NextRequest('http://localhost/api/webhooks/superfrete', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-me-signature': signature,
          },
          body,
        });
        const res = await webhookPOST(req);
        return res;
      },
    });

    await handle.promise;

    // Verify final shipment status
    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.status).toBe('DELIVERED');
    expect(shipment?.postedAt).toBeTruthy();
    expect(shipment?.deliveredAt).toBeTruthy();

    // Verify final order status
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('DELIVERED');
    expect(order?.postedAt).toBeTruthy();

    // Verify all 4 events were appended
    // Explicit order: without ORDER BY Postgres returns heap order, which stops matching insert
    // order once the per-test DELETE leaves free space for the events' updated row versions.
    const events = await db.orm.public.ShipmentEvent.where({ shipmentId })
      .orderBy((e) => e.createdAt.asc())
      .all();
    expect(events.length).toBe(4);
    const eventNames = events.map((e) => e.superfreteEvent);
    expect(eventNames).toEqual([
      'order.released',
      'order.generated',
      'order.posted',
      'order.delivered',
    ]);

    // Verify order status history transitions
    const history = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
    expect(history.some((h) => h.status === 'SHIPPED' && h.actor === 'system')).toBe(true);
    expect(history.some((h) => h.status === 'DELIVERED' && h.actor === 'system')).toBe(true);
  });

  it('halts simulation and leaves intermediate state when cancelled mid-flight', async () => {
    const { orderId, shipmentId, superfreteOrderId } = await seedOrderWithShipment('PAYMENT_APPROVED');

    let stepsDispatched = 0;
    const handle = scheduleDevShipmentSimulation({
      shipmentId,
      superfreteOrderId,
      orderId,
      trackingCode: 'SF111222333BR',
      stepMs: 0,
      dispatcher: async (payload, signature) => {
        stepsDispatched++;
        const body = JSON.stringify(payload);
        const req = new NextRequest('http://localhost/api/webhooks/superfrete', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-me-signature': signature,
          },
          body,
        });
        const res = await webhookPOST(req);
        if (payload.event === 'order.released') {
          handle.cancel();
        }
        return res;
      },
    });

    await handle.promise;

    expect(stepsDispatched).toBe(1);

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    expect(shipment?.status).toBe('LABEL_PURCHASED');

    const events = await db.orm.public.ShipmentEvent.where({ shipmentId }).all();
    expect(events.length).toBe(1);
    expect(events[0]?.superfreteEvent).toBe('order.released');
  });
});

