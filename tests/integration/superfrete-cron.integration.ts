import { jest } from '@jest/globals';
import { SuperFreteService } from '@/services/shipping/superfrete.service';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { GET as cronGET } from '@/app/api/cron/shipment-reconcile/route';
import { ExternalServiceError } from '@/lib/errors';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';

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

  describe('a poll that learns nothing new', () => {
    it('leaves updatedAt alone, so the unpaid clock and the staleness window keep running', async () => {
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({
        id,
        status: 'pending',
        trackingCode: 'KEEP1BR',
        raw: { tracking_url: 'https://t.test/KEEP1BR' },
      }));
      try {
        const updatedAt = hoursAgo(5 / 60);
        const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt, trackingCode: 'KEEP1BR', trackingUrl: 'https://t.test/KEEP1BR' });
        await call(SECRET);
        expect(info).toHaveBeenCalled();
        const after = await db.orm.public.Shipment.where({ orderId }).first();
        expect(new Date(String(after?.updatedAt)).getTime()).toBe(updatedAt.getTime());
      } finally {
        info.mockRestore();
      }
    });

    it('still saves a tracking code that changed, and moves updatedAt for it', async () => {
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({ id, status: 'pending', trackingCode: 'NEW1BR', raw: {} }));
      try {
        const updatedAt = hoursAgo(5 / 60);
        const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt, trackingCode: 'OLD1BR' });
        await call(SECRET);
        const after = await db.orm.public.Shipment.where({ orderId }).first();
        expect(after?.trackingCode).toBe('NEW1BR');
        expect(new Date(String(after?.updatedAt)).getTime()).toBeGreaterThan(updatedAt.getTime());
      } finally {
        info.mockRestore();
      }
    });
  });

  it('saves the tracking code a later poll learns for a status it already applied', async () => {
    const orderId = await seedOrderWithShipment({ status: 'DRAFT' });
    const answers = [null, 'LATE1BR'];
    const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => ({
      id,
      status: 'released',
      trackingCode: answers.shift() ?? null,
      raw: { updated_at: '2026-11-24T21:41:49.835Z' },
    }));
    try {
      await ShipmentService.reconcileOpenShipments([orderId]);
      expect((await db.orm.public.Shipment.where({ orderId }).first())?.status).toBe('LABEL_PURCHASED');
      await ShipmentService.reconcileOpenShipments([orderId]);
      expect(await db.orm.public.ShipmentEvent.where({ shipmentId: (await db.orm.public.Shipment.where({ orderId }).first())!.id }).all()).toHaveLength(1);
      expect((await db.orm.public.Shipment.where({ orderId }).first())?.trackingCode).toBe('LATE1BR');
    } finally {
      info.mockRestore();
    }
  });

  describe('a label SuperFrete no longer knows (it was removed in its panel)', () => {
    const notFound = () => new ExternalServiceError('Falha ao comunicar com a SuperFrete.', { code: 'SUPERFRETE_NOT_FOUND' });

    it('is released with an operator task once it waited past 10 minutes, so it is not paid twice', async () => {
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockRejectedValue(notFound());
      try {
        const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(11 / 60) });
        await call(SECRET);
        const released = await db.orm.public.Shipment.where({ orderId }).first();
        expect(released?.superfreteOrderId).toBeNull();
        expect(released?.status).toBe('DRAFT');
        const task = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).first();
        expect(task?.detail).toMatch(/painel da SuperFrete/);
        expect(`${task?.title} ${task?.detail}`).not.toMatch(/SUPERFRETE_NOT_FOUND|ExternalServiceError/);
      } finally {
        info.mockRestore();
      }
    });

    it('is kept inside the 10 minute window', async () => {
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockRejectedValue(notFound());
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(5 / 60) });
        await call(SECRET);
        expect((await db.orm.public.Shipment.where({ orderId }).first())?.superfreteOrderId).toBeTruthy();
        expect(await db.orm.public.AdminTask.where({ orderId }).all()).toHaveLength(0);
      } finally {
        info.mockRestore();
        errors.mockRestore();
      }
    });

    it('is kept on a shipment that is not waiting for confirmation', async () => {
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockRejectedValue(notFound());
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const orderId = await seedOrderWithShipment({ status: 'PRINTED', updatedAt: hoursAgo(7) });
        await call(SECRET);
        expect((await db.orm.public.Shipment.where({ orderId }).first())?.superfreteOrderId).toBeTruthy();
        expect(await db.orm.public.AdminTask.where({ orderId }).all()).toHaveLength(0);
      } finally {
        info.mockRestore();
        errors.mockRestore();
      }
    });

    it('raises one plain operator task, keeps the label and never reopens a resolved one when SuperFrete answers 404 without the not-found code (review round 3)', async () => {
      const unrecognised = new ExternalServiceError('Falha ao comunicar com a SuperFrete.', {
        provider: { provider: 'SuperFrete', operation: 'getOrderInfo', status: 404 },
      });
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockRejectedValue(unrecognised);
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(11 / 60) });
        const before = await db.orm.public.Shipment.where({ orderId }).first();
        await call(SECRET);
        await call(SECRET);
        const kept = await db.orm.public.Shipment.where({ orderId }).first();
        expect(kept?.superfreteOrderId).toBe(before?.superfreteOrderId);
        const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all();
        expect(tasks).toHaveLength(1);
        expect(tasks[0]?.detail).toMatch(/painel da SuperFrete/);
        expect(tasks[0]?.detail).toContain(before!.superfreteOrderId!);
        expect(`${tasks[0]?.title} ${tasks[0]?.detail}`).not.toMatch(/404|ExternalServiceError|getOrderInfo/);

        await db.orm.public.AdminTask.where({ id: tasks[0]!.id }).updateAll({ status: 'RESOLVED' });
        await call(SECRET);
        expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(1);
        expect((await db.orm.public.Shipment.where({ orderId }).first())?.superfreteOrderId).toBe(before?.superfreteOrderId);
      } finally {
        info.mockRestore();
        errors.mockRestore();
      }
    });

    /** The label is released by someone else between the poll's read and its claim. */
    function releasedWhilePolling(shipmentId: string) {
      return jest.spyOn(SuperFreteService, 'getOrderInfo').mockImplementation(async (id) => {
        await db.orm.public.Shipment.where({ id: shipmentId }).updateAll({ superfreteOrderId: null, status: 'DRAFT' });
        return { id, status: 'released', trackingCode: null, raw: {} };
      });
    }

    it('adopts the paid label again, with no operator task, when it was released while the poll applied it (review round 3)', async () => {
      const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(3 / 60) });
      const seeded = await db.orm.public.Shipment.where({ orderId }).first();
      const info = releasedWhilePolling(seeded!.id);
      try {
        await call(SECRET);
        const after = await db.orm.public.Shipment.where({ orderId }).first();
        expect(after?.superfreteOrderId).toBe(seeded?.superfreteOrderId);
        expect(after?.status).toBe('LABEL_PURCHASED');
        expect(await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all()).toHaveLength(0);
      } finally {
        info.mockRestore();
      }
    });

    it('replaces the open "dispatch again" task with one that says the label is paid, when the poll cannot link it (review round 3)', async () => {
      const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(3 / 60) });
      const seeded = await db.orm.public.Shipment.where({ orderId }).first();
      const label = seeded!.superfreteOrderId!;
      await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
        orderId,
        shipmentId: seeded!.id,
        title: 'Etiqueta liberada',
        detail: 'Despache de novo para comprar outra etiqueta.',
      });
      const info = releasedWhilePolling(seeded!.id);
      const find = jest.spyOn(ShipmentService, 'findForCarrierEvent').mockResolvedValue(null);
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await call(SECRET);
        expect((await db.orm.public.Shipment.where({ orderId }).first())?.superfreteOrderId).toBeNull();
        const tasks = await db.orm.public.AdminTask.where({ orderId, type: 'SHIPMENT_EXCEPTION' }).all();
        expect(tasks).toHaveLength(1);
        expect(tasks[0]?.title).toContain(label);
        expect(tasks[0]?.title).toMatch(/paga na SuperFrete/);
        expect(tasks[0]?.detail).toMatch(/Não despache de novo/);
        expect(`${tasks[0]?.title} ${tasks[0]?.detail}`).not.toMatch(/SHIPMENT_LABEL_RELEASED|ServiceUnavailableError/);
      } finally {
        find.mockRestore();
        info.mockRestore();
        errors.mockRestore();
      }
    });

    it('is kept when SuperFrete fails for any other reason', async () => {
      const info = jest.spyOn(SuperFreteService, 'getOrderInfo').mockRejectedValue(new ExternalServiceError('Falha ao comunicar com a SuperFrete.'));
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const orderId = await seedOrderWithShipment({ status: 'DRAFT', updatedAt: hoursAgo(11 / 60) });
        await call(SECRET);
        expect((await db.orm.public.Shipment.where({ orderId }).first())?.superfreteOrderId).toBeTruthy();
        expect(await db.orm.public.AdminTask.where({ orderId }).all()).toHaveLength(0);
      } finally {
        info.mockRestore();
        errors.mockRestore();
      }
    });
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
