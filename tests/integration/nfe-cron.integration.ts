import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { GET as cronGET } from '@/app/api/cron/nfe-reconcile/route';

const SECRET = process.env.CRON_SECRET!;

beforeAll(() => {
  process.env.MOCK_DADOSJAH = '1';
});

afterAll(() => {
  delete process.env.MOCK_DADOSJAH;
});

async function seedOrder(): Promise<string> {
  const id = crypto.randomUUID();
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email: `buyer-cron-${crypto.randomUUID()}@test.com`,
    name: 'Cliente Teste',
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  await db.orm.public.Order.create({
    id,
    userId: user.id,
    status: 'PAYMENT_APPROVED',
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    updatedAt: new Date(),
  });
  return id;
}

async function seedFiscalDocument(
  orderId: string,
  overrides: { emissionRequestedAt?: Date } = {},
): Promise<{ id: string; ref: string }> {
  const id = crypto.randomUUID();
  const ref = `pedido-${orderId}`;
  await db.orm.public.FiscalDocument.create({
    id,
    orderId,
    ref,
    status: 'PROCESSING',
    emissionRequestedAt: overrides.emissionRequestedAt ?? new Date(Date.now() - 5 * 60_000),
    createdAt: new Date(Date.now() - 5 * 60_000),
    updatedAt: new Date(),
  });
  return { id, ref };
}

function call(secret?: string) {
  return Promise.resolve(
    cronGET(
      new NextRequest('http://localhost/api/cron/nfe-reconcile', {
        headers: secret !== undefined ? { authorization: `Bearer ${secret}` } : {},
      }),
    ),
  );
}

describe('GET /api/cron/nfe-reconcile (DB integration)', () => {
  it('rejects a call with the wrong secret', async () => {
    const res = await call('wrong-secret');
    expect(res.status).toBe(401);
  });

  it('rejects a call with no secret', async () => {
    const res = await call();
    expect(res.status).toBe(401);
  });

  it('reconciles a stale PROCESSING document to AUTHORIZED', async () => {
    const orderId = await seedOrder();
    const { id } = await seedFiscalDocument(orderId);

    const res = await call(SECRET);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.checked).toBeGreaterThanOrEqual(1);

    const doc = await db.orm.public.FiscalDocument.where({ id }).first();
    expect(doc?.status).toBe('AUTHORIZED');
    expect(doc?.chave).toBeTruthy();
  });

  it('leaves a fresh (non-stale) PROCESSING document untouched', async () => {
    const orderId = await seedOrder();
    const { id } = await seedFiscalDocument(orderId, { emissionRequestedAt: new Date() });

    await call(SECRET);

    const doc = await db.orm.public.FiscalDocument.where({ id }).first();
    expect(doc?.status).toBe('PROCESSING');
  });
});
