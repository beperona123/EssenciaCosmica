import { jest } from '@jest/globals';
import { SuperFreteService } from '@/services/shipping/superfrete.service';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { GET as cronGET } from '@/app/api/cron/shipment-reconcile/route';

const SECRET = 'test-cron-secret-shipment-reconcile';
const originalSecret = process.env.CRON_SECRET;
const originalMockSuperfrete = process.env.MOCK_SUPERFRETE;

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  process.env.MOCK_SUPERFRETE = '1';
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = originalSecret;
  if (originalMockSuperfrete === undefined) delete process.env.MOCK_SUPERFRETE;
  else process.env.MOCK_SUPERFRETE = originalMockSuperfrete;
});

function call(secret?: string) {
  const headers: Record<string, string> = secret ? { authorization: `Bearer ${secret}` } : {};
  return Promise.resolve(cronGET(new NextRequest('http://localhost/api/cron/shipment-reconcile', { headers })));
}

async function seedOrderWithShipment(shipmentOverrides: Record<string, unknown>): Promise<string> {
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `buyer-cron-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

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

  return orderId;
}

function hoursAgo(h: number): Date {
  return new Date(Date.now() - h * 60 * 60 * 1000);
}

describe('GET /api/cron/shipment-reconcile (DB integration)', () => {
  it('rejects a missing secret', async () => {
    const res = await call();
    expect(res.status).toBe(401);
  });

  it('rejects a wrong secret', async () => {
    const res = await call('not-the-secret');
    expect(res.status).toBe(401);
  });

  it('rejects the correct secret when it only travels in the query string (fix-env-secret-hardening)', async () => {
    const res = await Promise.resolve(
      cronGET(new NextRequest(`http://localhost/api/cron/shipment-reconcile?secret=${encodeURIComponent(SECRET)}`)),
    );
    expect(res.status).toBe(401);
  });

  it('refreshes a silent non-terminal shipment and returns { checked, changed }', async () => {
    const staleOrderId = await seedOrderWithShipment({ status: 'LABEL_PURCHASED', updatedAt: hoursAgo(7) });
    await seedOrderWithShipment({ status: 'LABEL_PURCHASED', updatedAt: hoursAgo(1) }); // fresh, must be skipped
    const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({ id, status: 'posted', trackingCode: null, raw: {} }));

    const res = await call(SECRET);
    info.mockRestore();
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data.checked).toBe(1);
    expect(body.data.changed).toBe(1);

    const order = await db.orm.public.Order.where({ id: staleOrderId }).first();
    expect(order?.status).toBe('SHIPPED');
  });

  it('confirms a label whose webhook was lost after 2 minutes, not before', async () => {
    const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({ id, status: 'released', trackingCode: null, raw: {} }));
    try {
      const waiting = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(3 / 60) });
      const fresh = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(1 / 60) });
      await call(SECRET);
      const confirmed = await db.orm.public.Shipment.where({ orderId: waiting }).first();
      expect(confirmed?.status).toBe('LABEL_PURCHASED');
      expect(confirmed?.generatedAt).toBeTruthy();
      expect((await db.orm.public.Shipment.where({ orderId: fresh }).first())?.status).toBe('DRAFT');
    } finally {
      info.mockRestore();
    }
  });

  it('saves the tracking code the poll learns, without replacing a stored one with nothing', async () => {
    const lost = await seedOrderWithShipment({ status: 'LABEL_PURCHASED', updatedAt: hoursAgo(7) });
    const kept = await seedOrderWithShipment({ status: 'LABEL_PURCHASED', updatedAt: hoursAgo(7), trackingCode: 'KEEP1BR' });
    const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => {
      const mine = (await db.orm.public.Shipment.where({ superfreteOrderId: id }).first())?.orderId === lost;
      return { id, status: 'posted', trackingCode: mine ? 'POLL1BR' : null, raw: {} };
    });
    try {
      await call(SECRET);
      expect((await db.orm.public.Shipment.where({ orderId: lost }).first())?.trackingCode).toBe('POLL1BR');
      expect((await db.orm.public.Shipment.where({ orderId: kept }).first())?.trackingCode).toBe('KEEP1BR');
    } finally {
      info.mockRestore();
    }
  });

  it('releases a label SuperFrete still reports unpaid after 10 minutes, not before', async () => {
    const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({ id, status: 'pending', trackingCode: null, raw: {} }));
    try {
      const unpaid = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(11 / 60) });
      const waiting = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(5 / 60) });
      await call(SECRET);
      const released = await db.orm.public.Shipment.where({ orderId: unpaid }).first();
      expect(released?.superfreteOrderId).toBeNull();
      expect(released?.status).toBe('DRAFT');
      expect(await db.orm.public.AdminTask.where({ orderId: unpaid, type: 'SHIPMENT_EXCEPTION' }).first()).toBeTruthy();
      expect((await db.orm.public.Shipment.where({ orderId: waiting }).first())?.superfreteOrderId).toBeTruthy();
    } finally {
      info.mockRestore();
    }
  });

  it('includes a posted-but-silent shipment past 24h even though it is under the general staleness threshold otherwise', async () => {
    await seedOrderWithShipment({
      status: 'POSTED',
      postedAt: hoursAgo(25),
      deliveredAt: null,
      updatedAt: hoursAgo(25),
    });

    const res = await call(SECRET);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data.checked).toBe(1);
  });

  it('excludes a posted shipment silent for less than 24h (below the posted-silent threshold, above the general one)', async () => {
    await seedOrderWithShipment({
      status: 'POSTED',
      postedAt: hoursAgo(10),
      deliveredAt: null,
      updatedAt: hoursAgo(10),
    });

    const res = await call(SECRET);
    const body = await res.json();

    expect(body.data.checked).toBe(0);
  });
});
