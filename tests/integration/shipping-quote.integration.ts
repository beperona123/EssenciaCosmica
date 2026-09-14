import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { POST as shippingQuotePOST } from '@/app/api/shipping/quote/route';

async function seedProduct(): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    name: 'Óleo Teste',
    category: 'Óleo',
    tarotCard: 'A Estrela',
    description: 'Item de teste',
    price: '100',
    stock: 100,
    updatedAt: new Date(),
  });
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId: id,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: null,
    regularPrice: '100.00',
    status: 'ACTIVE',
  });
  return id;
}

async function seedShippingRule(state: string, price: string): Promise<void> {
  await db.orm.public.ShippingRule.create({
    id: crypto.randomUUID(),
    state,
    price,
    isActive: true,
  });
}

function shippingQuote(body: unknown) {
  return Promise.resolve(
    shippingQuotePOST(
      new NextRequest('http://localhost/api/shipping/quote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

describe('POST /api/shipping/quote (DB integration)', () => {
  it('requires no authentication', async () => {
    const productId = await seedProduct();
    const res = await shippingQuote({ cep: '20040-020', lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(200);
  });

  it('returns the flat fallback option for a state with an active ShippingRule (no product dims seeded)', async () => {
    const productId = await seedProduct();
    await seedShippingRule('RJ', '18.50');

    const res = await shippingQuote({ cep: '20040-020', lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.estimated).toBe(true);
    expect(body.data.options).toEqual([
      expect.objectContaining({ serviceId: 0, name: 'Frete padrão', price: 18.5, estimated: true }),
    ]);
  });

  it('rejects a malformed CEP with a validation error, without touching the DB', async () => {
    const productId = await seedProduct();
    const res = await shippingQuote({ cep: '123', lines: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an empty lines array', async () => {
    const res = await shippingQuote({ cep: '20040-020', lines: [] });
    expect(res.status).toBe(400);
  });
});
