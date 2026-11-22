import crypto from 'crypto';
import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';
import { ReservationService } from '@/services/cart/reservation.service';
import { ServiceUnavailableError } from '@/lib/errors';
import {
  CART_RESERVATION_TTL_SECONDS,
  resvBatchKey,
  resvCartKey,
  resvHoldKey,
} from '@/lib/constants/cart-reservation';
import { testCategoryId } from './fixtures/category';

async function seedBatch(availableQuantity = 10): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: 'Vela Teste',
    categoryId: await testCategoryId('Vela'),
    tarotCard: 'A Lua',
    description: 'Item de teste de reserva',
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
    price: '80',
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
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  return batchId;
}

describe('ReservationService (Redis + PG integration)', () => {
  describe('availableToPromise', () => {
    it('is the full batch quantity when nothing is held', async () => {
      const batchId = await seedBatch(10);
      expect(await ReservationService.availableToPromise(batchId, 'cart-x')).toBe(10);
    });

    it("subtracts another cart's live hold", async () => {
      const batchId = await seedBatch(10);
      await ReservationService.grant('cart-a', null, batchId, 4);
      expect(await ReservationService.availableToPromise(batchId, 'cart-b')).toBe(6);
    });

    it("does not subtract the requesting cart's own hold", async () => {
      const batchId = await seedBatch(10);
      await ReservationService.grant('cart-a', null, batchId, 3);
      expect(await ReservationService.availableToPromise(batchId, 'cart-a')).toBe(10);
    });

    it('ignores and sweeps an expired hold (hash field with no shadow key)', async () => {
      const batchId = await seedBatch(10);
      // Simulate a hold whose TTL has elapsed: hash field present, shadow gone.
      await redis.hset(resvBatchKey(batchId), 'cart-ghost', '4:0:');
      expect(await ReservationService.availableToPromise(batchId, 'cart-b')).toBe(10);
      expect(await redis.hexists(resvBatchKey(batchId), 'cart-ghost')).toBe(0);
    });

    it('never goes below zero', async () => {
      const batchId = await seedBatch(3);
      await ReservationService.grant('cart-a', null, batchId, 3);
      await redis.hset(resvBatchKey(batchId), 'cart-b', '5:0:');
      await redis.set(resvHoldKey(batchId, 'cart-b'), '5', 'EX', 900);
      expect(await ReservationService.availableToPromise(batchId, 'cart-a')).toBe(0);
    });
  });

  describe('grant', () => {
    it('grants the full amount when stock allows', async () => {
      const batchId = await seedBatch(5);
      const res = await ReservationService.grant('cart-a', 'user-a', batchId, 2);
      expect(res).toMatchObject({ granted: 2, requested: 2 });
      expect(res.expiresAt).not.toBeNull();
      expect(await redis.get(resvHoldKey(batchId, 'cart-a'))).toBe('2');
      const ttl = await redis.ttl(resvHoldKey(batchId, 'cart-a'));
      expect(ttl).toBeGreaterThan(CART_RESERVATION_TTL_SECONDS - 10);
    });

    it('clamps the grant to available-to-promise and marks the shortfall', async () => {
      const batchId = await seedBatch(5);
      await ReservationService.grant('cart-other', null, batchId, 3); // leaves 2
      const res = await ReservationService.grant('cart-a', null, batchId, 8);
      expect(res.granted).toBe(2);
      expect(res.requested).toBe(8);
    });

    it('overwrites an existing hold with a fresh full TTL', async () => {
      const batchId = await seedBatch(10);
      await ReservationService.grant('cart-a', null, batchId, 2);
      await redis.expire(resvHoldKey(batchId, 'cart-a'), 100);
      await ReservationService.grant('cart-a', null, batchId, 5);
      expect(await redis.get(resvHoldKey(batchId, 'cart-a'))).toBe('5');
      expect(await redis.ttl(resvHoldKey(batchId, 'cart-a'))).toBeGreaterThan(
        CART_RESERVATION_TTL_SECONDS - 10,
      );
    });

    it('releases the hold on quantity 0', async () => {
      const batchId = await seedBatch(10);
      await ReservationService.grant('cart-a', null, batchId, 4);
      const res = await ReservationService.grant('cart-a', null, batchId, 0);
      expect(res).toEqual({ granted: 0, requested: 0, expiresAt: null, limitReached: false });
      expect(await redis.exists(resvHoldKey(batchId, 'cart-a'))).toBe(0);
      expect(await redis.hexists(resvBatchKey(batchId), 'cart-a')).toBe(0);
      expect(await redis.sismember(resvCartKey('cart-a'), batchId)).toBe(0);
      expect(await ReservationService.availableToPromise(batchId, 'cart-b')).toBe(10);
    });

    it('two concurrent grants for the last unit yield one full and one clamped', async () => {
      const batchId = await seedBatch(1);
      const [a, b] = await Promise.all([
        ReservationService.grant('cart-a', null, batchId, 1),
        ReservationService.grant('cart-b', null, batchId, 1),
      ]);
      const granted = [a.granted, b.granted].sort();
      expect(granted).toEqual([0, 1]);
    });
  });

  describe('refreshAll', () => {
    it('resets the TTL of every hold in the cart, not just one', async () => {
      const b1 = await seedBatch(10);
      const b2 = await seedBatch(10);
      await ReservationService.grant('cart-a', null, b1, 1);
      await ReservationService.grant('cart-a', null, b2, 1);
      await redis.expire(resvHoldKey(b1, 'cart-a'), 60);
      await redis.expire(resvHoldKey(b2, 'cart-a'), 60);

      await ReservationService.refreshAll('cart-a');

      expect(await redis.ttl(resvHoldKey(b1, 'cart-a'))).toBeGreaterThan(
        CART_RESERVATION_TTL_SECONDS - 10,
      );
      expect(await redis.ttl(resvHoldKey(b2, 'cart-a'))).toBeGreaterThan(
        CART_RESERVATION_TTL_SECONDS - 10,
      );
    });

    it('prunes a cart-set member whose hold has already expired', async () => {
      const b1 = await seedBatch(10);
      await ReservationService.grant('cart-a', null, b1, 1);
      await redis.del(resvHoldKey(b1, 'cart-a')); // simulate expiry
      await ReservationService.refreshAll('cart-a');
      expect(await redis.sismember(resvCartKey('cart-a'), b1)).toBe(0);
    });
  });

  describe('listHolds', () => {
    it('returns the empty shape for a cart with no holds', async () => {
      expect(await ReservationService.listHolds('cart-empty')).toEqual({
        holds: [],
        soonestExpiresAt: null,
      });
    });

    it('returns each hold and the single soonest expiry', async () => {
      const b1 = await seedBatch(10);
      const b2 = await seedBatch(10);
      await ReservationService.grant('cart-a', null, b1, 2);
      await ReservationService.grant('cart-a', null, b2, 1);
      // Make b2 expire sooner.
      await redis.expire(resvHoldKey(b2, 'cart-a'), 300);
      await redis.hset(resvBatchKey(b2), 'cart-a', `1:${Math.floor(Date.now() / 1000) + 300}:`);

      const result = await ReservationService.listHolds('cart-a');
      expect(result.holds).toHaveLength(2);
      expect(result.holds.map((h) => h.batchId).sort()).toEqual([b1, b2].sort());
      const b2Hold = result.holds.find((h) => h.batchId === b2)!;
      expect(result.soonestExpiresAt).toBe(b2Hold.expiresAt);
    });
  });

  describe('releaseCartHolds', () => {
    it('drops every hold and the cart set', async () => {
      const b1 = await seedBatch(10);
      const b2 = await seedBatch(10);
      await ReservationService.grant('cart-a', null, b1, 2);
      await ReservationService.grant('cart-a', null, b2, 3);

      await ReservationService.releaseCartHolds('cart-a');

      expect(await redis.exists(resvCartKey('cart-a'))).toBe(0);
      expect(await redis.exists(resvHoldKey(b1, 'cart-a'))).toBe(0);
      expect(await redis.exists(resvHoldKey(b2, 'cart-a'))).toBe(0);
      expect(await ReservationService.availableToPromise(b1, 'cart-b')).toBe(10);
    });
  });

  describe('fails closed on a Redis outage', () => {
    // The ESM integration-test config injects no `jest` global (see
    // orders-pix.integration.ts), so swap the method by hand and restore it.
    const realEval = redis.eval.bind(redis);
    const realSmembers = redis.smembers.bind(redis);
    afterEach(() => {
      (redis as unknown as { eval: unknown }).eval = realEval;
      (redis as unknown as { smembers: unknown }).smembers = realSmembers;
    });

    it('grant surfaces ServiceUnavailableError and grants nothing', async () => {
      const batchId = await seedBatch(10);
      (redis as unknown as { eval: unknown }).eval = () =>
        Promise.reject(new Error('connection lost'));
      await expect(ReservationService.grant('cart-a', null, batchId, 2)).rejects.toBeInstanceOf(
        ServiceUnavailableError,
      );
      (redis as unknown as { eval: unknown }).eval = realEval;
      expect(await redis.exists(resvHoldKey(batchId, 'cart-a'))).toBe(0);
    });

    it('listHolds surfaces ServiceUnavailableError rather than stale data', async () => {
      (redis as unknown as { smembers: unknown }).smembers = () =>
        Promise.reject(new Error('connection lost'));
      await expect(ReservationService.listHolds('cart-a')).rejects.toBeInstanceOf(
        ServiceUnavailableError,
      );
    });
  });
});
