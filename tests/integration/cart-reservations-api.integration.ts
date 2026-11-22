import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { PUT as reservationsPUT, GET as reservationsGET } from '@/app/api/cart/reservations/route';
import {
  CART_RESERVATION_TTL_SECONDS,
  CART_TOKEN_COOKIE,
  RESERVATION_NEW_CARTS_PER_HOUR,
  RESERVATION_WRITES_PER_15_MIN,
} from '@/lib/constants/cart-reservation';
import { ReservationService } from '@/services/cart/reservation.service';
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
    // Scaled to the five-units-per-product ceiling (fix-cart-reservation-hoarding): stock still decides here.
    const { batchId } = await seedBatch(5);
    const cartA = crypto.randomUUID();
    const cartB = crypto.randomUUID();

    await put({ batchId, quantity: 2 }, cartA);

    const clamped = await (await put({ batchId, quantity: 4 }, cartB)).json();
    expect(clamped).toMatchObject({ granted: 3, requested: 4, shortfall: 1, limitReached: false });

    await put({ batchId, quantity: 0 }, cartA); // A releases
    await put({ batchId, quantity: 0 }, cartB); // reset B

    const raised = await (await put({ batchId, quantity: 5 }, cartB)).json();
    expect(raised.granted).toBe(5);
  });
});

async function seedSiblingBatch(productId: string, availableQuantity: number): Promise<string> {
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
  return batchId;
}

describe('per-product ceiling (fix-cart-reservation-hoarding)', () => {
  it('a cookie-less request for 99999 units holds five and leaves the rest to other carts', async () => {
    const { batchId } = await seedBatch(40);

    const res = await put({ batchId, quantity: 99999 });
    const json = await res.json();
    expect(json).toMatchObject({ granted: 5, requested: 99999, limitReached: true, maxPerProduct: 5 });

    const other = await (await put({ batchId, quantity: 40 }, crypto.randomUUID())).json();
    expect(other.granted).toBe(5); // the second cart is capped too, and 30 units are still free
    expect(await ReservationService.availableToPromise(batchId)).toBe(30);
  });

  it('counts the cart’s holds in the product’s other batches toward the ceiling', async () => {
    const { productId, batchId: oldBatch } = await seedBatch(10);
    const token = crypto.randomUUID();
    expect((await (await put({ batchId: oldBatch, quantity: 3 }, token)).json()).granted).toBe(3);

    // The first batch closes (pre-sale over); its hold lives on for the rest of the TTL.
    await db.orm.public.Batch.where({ id: oldBatch }).update({ status: 'SOLD_OUT' });
    const newBatch = await seedSiblingBatch(productId, 10);

    const json = await (await put({ batchId: newBatch, quantity: 4 }, token)).json();
    expect(json).toMatchObject({ granted: 2, requested: 4, limitReached: true });
  });

  it('does not report the ceiling when stock cut the grant', async () => {
    const { batchId } = await seedBatch(2);
    const json = await (await put({ batchId, quantity: 4 }, crypto.randomUUID())).json();
    expect(json).toMatchObject({ granted: 2, requested: 4, limitReached: false, maxPerProduct: 5 });
  });

  it('two carts racing for the last five units never hold more than five in total', async () => {
    const { batchId } = await seedBatch(5);
    const results: Array<{ granted: number }> = await Promise.all(
      Array.from({ length: 6 }, async () => (await put({ batchId, quantity: 5 }, crypto.randomUUID())).json()),
    );
    const total = results.reduce((sum, r) => sum + r.granted, 0);
    expect(total).toBe(5);
    expect(await ReservationService.availableToPromise(batchId)).toBe(0);
  });
});

describe('reservation rate limits (fix-cart-reservation-hoarding)', () => {
  it('refuses the 31st cookie-less request within the hour: 429, no cart minted, nothing held', async () => {
    const { batchId } = await seedBatch(1000);
    for (let i = 0; i < RESERVATION_NEW_CARTS_PER_HOUR; i++) {
      const ok = await put({ batchId, quantity: 1 });
      expect(ok.status).toBe(200);
    }
    const heldBefore = await ReservationService.availableToPromise(batchId);

    const res = await put({ batchId, quantity: 1 });
    expect(res.status).toBe(429);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.json()).toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      error: expect.stringMatching(/^Muitos carrinhos/),
    });
    expect(await ReservationService.availableToPromise(batchId)).toBe(heldBefore);
  });

  it('refuses the 121st write of one cart within 15 minutes', async () => {
    const { batchId } = await seedBatch(10);
    const token = crypto.randomUUID();
    for (let i = 0; i < RESERVATION_WRITES_PER_15_MIN; i++) {
      const ok = await put({ batchId, quantity: (i % 3) + 1 }, token);
      expect(ok.status).toBe(200);
    }
    const res = await put({ batchId, quantity: 1 }, token);
    expect(res.status).toBe(429);
  });

  it('does not throttle ordinary shopping', async () => {
    const a = await seedBatch(10);
    const b = await seedBatch(10);
    const first = await put({ batchId: a.batchId, quantity: 1 });
    const token = /cartToken=([^;]+)/.exec(first.headers.get('set-cookie') ?? '')?.[1] ?? '';
    expect(token).not.toBe('');
    const statuses = [
      (await put({ batchId: b.batchId, quantity: 2 }, token)).status,
      (await put({ batchId: a.batchId, quantity: 3 }, token)).status,
      (await put({ batchId: b.batchId, quantity: 1 }, token)).status,
      (await put({ batchId: a.batchId, quantity: 0 }, token)).status,
    ];
    expect(statuses).toEqual([200, 200, 200, 200]);
  });
});
