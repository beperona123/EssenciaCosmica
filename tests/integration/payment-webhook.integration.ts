import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { POST as webhookPOST } from '@/app/api/webhooks/payment-confirmation/route';
import { PATCH as adminOrderPATCH } from '@/app/api/admin/orders/[id]/route';

const SECRET = 'test-abacatepay-webhook-secret';
const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const originalSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.ABACATEPAY_WEBHOOK_SECRET;
  else process.env.ABACATEPAY_WEBHOOK_SECRET = originalSecret;
});

async function seedOrder(status: string): Promise<string> {
  const id = crypto.randomUUID();
  const email = `buyer-webhook-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  await db.orm.public.Order.create({
    id,
    userId: user.id,
    status,
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    updatedAt: new Date(),
  });
  await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId: id, status });
  return id;
}

function abacatePayEvent(orderId: string, event = 'transparent.completed') {
  return {
    id: `log_${crypto.randomUUID()}`,
    event,
    apiVersion: 2,
    devMode: true,
    data: {
      id: `pix_char_${crypto.randomUUID()}`,
      status: 'PAID',
      externalId: orderId,
    },
  };
}

function call(body: unknown, webhookSecret?: string) {
  const qs = webhookSecret !== undefined ? `?webhookSecret=${encodeURIComponent(webhookSecret)}` : '';
  return Promise.resolve(
    webhookPOST(
      new NextRequest(`http://localhost/api/webhooks/payment-confirmation${qs}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

async function historyFor(orderId: string) {
  const rows = await db.orm.public.OrderStatusHistory.where({ orderId }).all();
  return [...rows].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

describe('POST /api/webhooks/payment-confirmation (AbacatePay, DB integration)', () => {
  it('rejects every call when the webhook secret is unset (fail closed)', async () => {
    delete process.env.ABACATEPAY_WEBHOOK_SECRET;
    const orderId = await seedOrder('AWAITING_PAYMENT');

    const res = await call(abacatePayEvent(orderId), SECRET);
    expect(res.status).toBe(500);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('rejects a call with no webhookSecret query param', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayEvent(orderId));
    expect(res.status).toBe(401);
  });

  it('rejects a call with the wrong webhookSecret', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayEvent(orderId), 'wrong-secret');
    expect(res.status).toBe(401);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('acknowledges but ignores an event type it does not act on', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await call(abacatePayEvent(orderId, 'transparent.refunded'), SECRET);
    expect(res.status).toBe(200);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('approves payment on a verified transparent.completed event and records history', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');

    const res = await call(abacatePayEvent(orderId), SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.status).toBe('PAYMENT_APPROVED');
    expect(json.changed).toBe(true);

    const history = await historyFor(orderId);
    expect(history.map((h) => h.status)).toEqual(['AWAITING_PAYMENT', 'PAYMENT_APPROVED']);
  });

  it('makes a duplicate confirmation event for the same order a no-op', async () => {
    const orderId = await seedOrder('AWAITING_PAYMENT');
    const event = abacatePayEvent(orderId);

    const first = await call(event, SECRET);
    expect(first.status).toBe(200);

    const second = await call(event, SECRET);
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson.changed).toBe(false);
    expect(secondJson.data.status).toBe('PAYMENT_APPROVED');

    const history = await historyFor(orderId);
    expect(history).toHaveLength(2);
  });

  it('makes a confirmation for an order already past AWAITING_PAYMENT a no-op', async () => {
    const orderId = await seedOrder('PRODUCING');
    const res = await call(abacatePayEvent(orderId), SECRET);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.changed).toBe(false);
    expect(json.data.status).toBe('PRODUCING');
  });
});

describe('Admin manual transition regression (customer-order-lifecycle × admin-orders)', () => {
  it('still blocks an admin from PATCHing an order out of AWAITING_PAYMENT', async () => {
    const email = `admin-webhook-regress-${crypto.randomUUID()}@test.com`;
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email,
      name: 'Regress Admin',
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      role: 'ADMIN',
      updatedAt: new Date(),
    });
    await AuthService.requestAdminMFA(email, ADMIN_PASSWORD, '127.0.0.1');
    const { accessToken } = await AuthService.verifyAdminMFA(email, ADMIN_PASSWORD, MFA_CODE, '127.0.0.1');

    const orderId = await seedOrder('AWAITING_PAYMENT');
    const res = await adminOrderPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { cookie: `accessToken=${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'PAYMENT_APPROVED' }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(res.status).toBe(400);

    const order = await db.orm.public.Order.where({ id: orderId }).first();
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });
});
