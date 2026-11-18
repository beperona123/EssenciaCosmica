import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { PUT as reservationsPUT, GET as reservationsGET } from '@/app/api/cart/reservations/route';
import { CART_RESERVATION_TTL_SECONDS, CART_TOKEN_COOKIE } from '@/lib/constants/cart-reservation';
import { testCategoryId } from './fixtures/category';

async function seedBatch(availableQuantity = 10): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: 'Incenso Teste',
    categoryId: await testCategoryId('Incenso'),
    tarotCard: 'O Sol',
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
    price: '30',
    stock: availableQuantity,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: availableQuantity,
    availableQuantity,
    preSalePrice: null,
    regularPrice: '30.00',
    status: 'ACTIVE',
  });
  return { productId, batchId };
}

function put(body: unknown, cartToken?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cartToken) headers.cookie = `${CART_TOKEN_COOKIE}=${cartToken}`;
  return reservationsPUT(
    new NextRequest('http://localhost/api/cart/reservations', {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    }),
  );
}

function get(cartToken?: string) {
  const headers: Record<string, string> = {};
  if (cartToken) headers.cookie = `${CART_TOKEN_COOKIE}=${cartToken}`;
  return reservationsGET(
    new NextRequest('http://localhost/api/cart/reservations', { method: 'GET', headers }),
  );
}

describe('PUT /api/cart/reservations', () => {
  it('grants the full amount and issues a cartToken cookie on first call', async () => {
    const { batchId } = await seedBatch(10);
    const res = await put({ batchId, quantity: 3 });
    expect(res.status).toBe(200);

    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${CART_TOKEN_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');

    const json = await res.json();
    expect(json).toMatchObject({ batchId, granted: 3, requested: 3, shortfall: 0 });
    expect(json.expiresAt).toEqual(expect.any(String));
  });

  it('reuses the cartToken when the cookie is already present', async () => {
    const { batchId } = await seedBatch(10);
    const token = crypto.randomUUID();
    const res = await put({ batchId, quantity: 1 }, token);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await res.json()).granted).toBe(1);

    const listed = await (await get(token)).json();
    expect(listed.holds).toHaveLength(1);
  });

  it('clamps the grant and reports the shortfall', async () => {
    const { batchId } = await seedBatch(5);
    await put({ batchId, quantity: 3 }, crypto.randomUUID()); // other cart takes 3
    const res = await put({ batchId, quantity: 8 }, crypto.randomUUID());
    const json = await res.json();
    expect(json).toMatchObject({ granted: 2, requested: 8, shortfall: 6 });
  });

  it('releases the hold on quantity 0', async () => {
    const { batchId } = await seedBatch(10);
    const token = crypto.randomUUID();
    await put({ batchId, quantity: 4 }, token);
    const res = await put({ batchId, quantity: 0 }, token);
    expect((await res.json())).toMatchObject({ granted: 0, requested: 0, expiresAt: null });
    expect((await (await get(token)).json()).holds).toHaveLength(0);
  });

  it('resolves productId to a sellable batch when no batchId is given', async () => {
    const { productId, batchId } = await seedBatch(10);
    const res = await put({ productId, quantity: 2 }, crypto.randomUUID());
    expect((await res.json())).toMatchObject({ batchId, granted: 2 });
  });

  it('rejects a negative quantity with 400', async () => {
    const { batchId } = await seedBatch(10);
    const res = await put({ batchId, quantity: -1 }, crypto.randomUUID());
    expect(res.status).toBe(400);
  });

  it('rejects a non-integer quantity with 400', async () => {
    const { batchId } = await seedBatch(10);
    const res = await put({ batchId, quantity: 2.5 }, crypto.randomUUID());
    expect(res.status).toBe(400);
  });

  it('rejects a body with neither batchId nor productId with 400', async () => {
    const res = await put({ quantity: 1 }, crypto.randomUUID());
    expect(res.status).toBe(400);
  });
});

describe('GET /api/cart/reservations', () => {
  it('returns the empty shape when no cartToken cookie is present', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ holds: [], soonestExpiresAt: null, ttlSeconds: CART_RESERVATION_TTL_SECONDS });
  });

  it('reports the hold TTL so the checkout copy can name it', async () => {
    const { batchId } = await seedBatch(10);
    const token = crypto.randomUUID();
    await put({ batchId, quantity: 1 }, token);

    const json = await (await get(token)).json();
    expect(json.ttlSeconds).toBe(CART_RESERVATION_TTL_SECONDS);
  });

  it('returns the cart’s holds and the soonest expiry', async () => {
    const { batchId } = await seedBatch(10);
    const token = crypto.randomUUID();
    await put({ batchId, quantity: 2 }, token);

    const json = await (await get(token)).json();
    expect(json.holds).toEqual([
      expect.objectContaining({ batchId, quantity: 2, expiresAt: expect.any(String) }),
    ]);
    expect(json.soonestExpiresAt).toBe(json.holds[0].expiresAt);
  });
});

describe('cross-cart availability (task 2.3)', () => {
  it('cart A’s hold reduces cart B’s grant; releasing it restores availability', async () => {
    const { batchId } = await seedBatch(10);
    const cartA = crypto.randomUUID();
    const cartB = crypto.randomUUID();

    await put({ batchId, quantity: 4 }, cartA);

    const clamped = await (await put({ batchId, quantity: 8 }, cartB)).json();
    expect(clamped).toMatchObject({ granted: 6, requested: 8, shortfall: 2 });

    await put({ batchId, quantity: 0 }, cartA); // A releases
    await put({ batchId, quantity: 0 }, cartB); // reset B

    const raised = await (await put({ batchId, quantity: 10 }, cartB)).json();
    expect(raised.granted).toBe(10);
  });
});
