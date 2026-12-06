import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';
import { SELLABLE_BATCH_STATUSES } from '@/lib/constants/batch-status';
import { ApplicationError, NotFoundError, ServiceUnavailableError } from '@/lib/errors';
import { logError } from '@/lib/log';
import {
  CART_RESERVATION_TTL_SECONDS,
  MAX_UNITS_PER_PRODUCT,
  resvBatchKey,
  resvCartKey,
  resvHoldKey,
} from '@/lib/constants/cart-reservation';

/**
 * Time-boxed, per-cart holds on `Batch` stock, backed entirely by Redis TTL
 * keys (no DB rows, no sweeper job).
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 * Data shape / rationale: `src/lib/constants/cart-reservation.ts` and
 * `openspec/changes/cart-stock-reservation/design.md`.
 */

export interface Hold {
  readonly batchId: string;
  readonly quantity: number;
  /** ISO-8601. */
  readonly expiresAt: string;
}

export interface GrantResult {
  readonly granted: number;
  readonly requested: number;
  /** ISO-8601; `null` when nothing is held (a full release, or a 0 grant). */
  readonly expiresAt: string | null;
  /** True when the per-product ceiling (`MAX_UNITS_PER_PRODUCT`), not stock, cut the grant. */
  readonly limitReached: boolean;
}

export interface ListHoldsResult {
  readonly holds: Hold[];
  /** ISO-8601 of the soonest-expiring hold, or `null` when there are none. */
  readonly soonestExpiresAt: string | null;
}

/**
 * Atomic grant: sweep expired hash fields, sum every *other* cart's live hold,
 * `granted = clamp(requested, 0, min(availableQuantity - sumOthers, ceiling - ownElsewhere))`
 * where `ownElsewhere` is what this same cart already holds of the product in its *other*
 * batches, then persist the hold (shadow key + hash field + cart set) with a fresh TTL.
 * Returns `{ granted, expiresAtEpoch, limitReached }`; `limitReached` is 1 when the
 * ceiling alone would have cut the request (fix-cart-reservation-hoarding).
 *
 * KEYS: [1] `resv:batch:{batchId}`  [2] `resv:cart:{cartToken}`
 * ARGV: [1] batchId  [2] cartToken  [3] requested  [4] ttl  [5] availableQuantity  [6] userId
 *       [7] ceiling (units of one product)  [8..] the product's other batch ids
 */
const GRANT_LUA = `
local batchKey = KEYS[1]
local cartKey = KEYS[2]
local batchId = ARGV[1]
local cartToken = ARGV[2]
local requested = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])
local avail = tonumber(ARGV[5])
local userId = ARGV[6]
local ceiling = tonumber(ARGV[7])
-- Keys built here carry the client's ioredis keyPrefix too (only KEYS[] get it automatically):
-- whatever precedes 'resv:batch:<batchId>' in KEYS[1]. Empty outside the integration workers.
local prefix = string.sub(batchKey, 1, #batchKey - #('resv:batch:' .. batchId))

local now = tonumber(redis.call('TIME')[1])
local expiresAt = now + ttl

local all = redis.call('HGETALL', batchKey)
local sumOthers = 0
for i = 1, #all, 2 do
  local field = all[i]
  local val = all[i + 1]
  if redis.call('EXISTS', prefix .. 'resv:hold:' .. batchId .. ':' .. field) == 1 then
    if field ~= cartToken then
      local qty = tonumber(string.match(val, '^(%d+)'))
      if qty then sumOthers = sumOthers + qty end
    end
  else
    redis.call('HDEL', batchKey, field)
  end
end

local atp = avail - sumOthers
if atp < 0 then atp = 0 end

local ownElsewhere = 0
for i = 8, #ARGV do
  local held = redis.call('GET', prefix .. 'resv:hold:' .. ARGV[i] .. ':' .. cartToken)
  if held then ownElsewhere = ownElsewhere + tonumber(held) end
end
local cap = ceiling - ownElsewhere
if cap < 0 then cap = 0 end

local granted = requested
if granted > atp then granted = atp end
if granted > cap then granted = cap end
local limitReached = 0
if requested > cap and cap <= atp then limitReached = 1 end

if granted > 0 then
  redis.call('SET', prefix .. 'resv:hold:' .. batchId .. ':' .. cartToken, granted, 'EX', ttl)
  redis.call('HSET', batchKey, cartToken, granted .. ':' .. expiresAt .. ':' .. userId)
  redis.call('SADD', cartKey, batchId)
  redis.call('EXPIRE', cartKey, ttl)
end

return { granted, expiresAt, limitReached }
`;

/**
 * Reset the TTL of every live hold belonging to one cart (and the cart set
 * itself), refreshing each hash field's stored expiry epoch. Prunes set
 * members whose shadow key is already gone. Returns the new expiry epoch.
 *
 * KEYS: [1] `resv:cart:{cartToken}`   ARGV: [1] cartToken  [2] ttl
 */
const REFRESH_ALL_LUA = `
local cartKey = KEYS[1]
local cartToken = ARGV[1]
local ttl = tonumber(ARGV[2])
local now = tonumber(redis.call('TIME')[1])
local expiresAt = now + ttl
-- The client's ioredis keyPrefix, as in GRANT_LUA (KEYS[1] is '<prefix>resv:cart:<cartToken>').
local prefix = string.sub(cartKey, 1, #cartKey - #('resv:cart:' .. cartToken))

local batchIds = redis.call('SMEMBERS', cartKey)
for _, batchId in ipairs(batchIds) do
  local holdKey = prefix .. 'resv:hold:' .. batchId .. ':' .. cartToken
  local batchKey = prefix .. 'resv:batch:' .. batchId
  if redis.call('EXISTS', holdKey) == 1 then
    redis.call('EXPIRE', holdKey, ttl)
    local val = redis.call('HGET', batchKey, cartToken)
    if val then
      local qty = string.match(val, '^(%d+)')
      local userId = string.match(val, '^%d+:%d+:(.*)$')
      if userId == nil then userId = '' end
      redis.call('HSET', batchKey, cartToken, qty .. ':' .. expiresAt .. ':' .. userId)
    end
  else
    redis.call('SREM', cartKey, batchId)
    redis.call('HDEL', batchKey, cartToken)
  end
end

if redis.call('SCARD', cartKey) > 0 then
  redis.call('EXPIRE', cartKey, ttl)
end

return expiresAt
`;

function epochToIso(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString();
}

/** Second segment of a `qty:expiresAtEpoch:userId` hash value, or `null`. */
function expiresAtFromHashValue(value: string | null): number | null {
  if (!value) return null;
  const parts = value.split(':');
  const epoch = Number.parseInt(parts[1] ?? '', 10);
  return Number.isFinite(epoch) ? epoch : null;
}

/**
 * Run a Redis-touching block, translating any failure that is not already an
 * `ApplicationError` into a `ServiceUnavailableError` (HTTP 503) so callers
 * fail closed instead of granting unverified stock.
 */
async function failClosed<T>(op: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApplicationError) throw err;
    logError('reservation.service', `${op} failed`, err);
    throw new ServiceUnavailableError(`Reservation store unavailable during ${op}`, {
      userMessage: 'Não foi possível reservar o estoque agora. Tente novamente.',
      cause: err,
    });
  }
}

/** `null` when the batch takes no new holds (not `PRE_SALE`/`ACTIVE`, fix-sold-out-batch-still-sells). */
async function getSellableBatch(batchId: string): Promise<{ available: number; productId: string } | null> {
  const batch = await db.orm.public.Batch.where({ id: batchId }).first();
  if (!batch) throw new NotFoundError('Lote não encontrado.');
  if (!SELLABLE_BATCH_STATUSES.includes(batch.status)) return null;
  return { available: Number(batch.availableQuantity), productId: batch.productId };
}

/** The product's other batches: the cart's holds there count toward the per-product ceiling. */
async function siblingBatchIds(productId: string, batchId: string): Promise<string[]> {
  const rows = await db.orm.public.Batch.where({ productId }).all();
  return rows.map((row) => row.id).filter((id) => id !== batchId);
}

export class ReservationService {
  /**
   * Available-to-promise for a batch: `Batch.availableQuantity` minus the
   * summed live held quantity of every cart **other than** `exceptCartToken`.
   * Expired holds are dropped from the batch hash before the sum.
   */
  static async availableToPromise(batchId: string, exceptCartToken?: string): Promise<number> {
    return failClosed('availableToPromise', async () => {
      const hash = await redis.hgetall(resvBatchKey(batchId));
      const fields = Object.keys(hash);

      let sumOthers = 0;
      const stale: string[] = [];
      if (fields.length > 0) {
        const pipeline = redis.pipeline();
        for (const field of fields) pipeline.exists(resvHoldKey(batchId, field));
        const results = (await pipeline.exec()) ?? [];
        fields.forEach((field, i) => {
          const alive = Number(results[i]?.[1]) === 1;
          if (!alive) {
            stale.push(field);
            return;
          }
          if (field === exceptCartToken) return;
          const qty = Number.parseInt(hash[field]?.split(':')[0] ?? '', 10);
          if (Number.isFinite(qty)) sumOthers += qty;
        });
        if (stale.length > 0) await redis.hdel(resvBatchKey(batchId), ...stale);
      }

      const batch = await getSellableBatch(batchId);
      return batch === null ? 0 : Math.max(0, batch.available - sumOthers);
    });
  }

  /**
   * Grant `min(quantity, availableToPromise, ceiling left for the product)` units of `batchId` to the cart,
   * (over)writing its hold with a fresh full TTL. `quantity: 0` releases the
   * cart's hold on that batch. Records `userId` on the hold for admin
   * visibility only — it is never a hold key.
   */
  static async grant(
    cartToken: string,
    userId: string | null,
    batchId: string,
    quantity: number,
  ): Promise<GrantResult> {
    if (!Number.isInteger(quantity) || quantity < 0) {
      // Guarded again here so a bad internal caller can't corrupt Redis; the
      // route validates with Zod first.
      throw new NotFoundError('Quantidade inválida.');
    }

    return failClosed('grant', async () => {
      if (quantity === 0) {
        await redis
          .multi()
          .del(resvHoldKey(batchId, cartToken))
          .hdel(resvBatchKey(batchId), cartToken)
          .srem(resvCartKey(cartToken), batchId)
          .exec();
        return { granted: 0, requested: 0, expiresAt: null, limitReached: false };
      }

      const batch = await getSellableBatch(batchId);
      if (batch === null) {
        // A sold-out (or draft) batch: nothing is held, and the cart's own hold goes.
        await redis
          .multi()
          .del(resvHoldKey(batchId, cartToken))
          .hdel(resvBatchKey(batchId), cartToken)
          .srem(resvCartKey(cartToken), batchId)
          .exec();
        return { granted: 0, requested: quantity, expiresAt: null, limitReached: false };
      }
      const siblings = await siblingBatchIds(batch.productId, batchId);
      const raw = (await redis.eval(
        GRANT_LUA,
        2,
        resvBatchKey(batchId),
        resvCartKey(cartToken),
        batchId,
        cartToken,
        String(quantity),
        String(CART_RESERVATION_TTL_SECONDS),
        String(batch.available),
        userId ?? '',
        String(MAX_UNITS_PER_PRODUCT),
        ...siblings,
      )) as [number, number, number];

      const granted = Number(raw[0]);
      const expiresAtEpoch = Number(raw[1]);
      return {
        granted,
        requested: quantity,
        expiresAt: granted > 0 ? epochToIso(expiresAtEpoch) : null,
        limitReached: Number(raw[2]) === 1,
      };
    });
  }

  /**
   * Reset the TTL of **every** current hold belonging to the cart. Called
   * after every successful `grant` so the single countdown the buyer sees
   * stays meaningful.
   */
  static async refreshAll(cartToken: string): Promise<void> {
    await failClosed('refreshAll', async () => {
      await redis.eval(
        REFRESH_ALL_LUA,
        1,
        resvCartKey(cartToken),
        cartToken,
        String(CART_RESERVATION_TTL_SECONDS),
      );
    });
  }

  /**
   * The cart's live holds and the single soonest `expiresAt` across them
   * (`null` when there are none). Prunes set members whose shadow key has
   * already expired.
   */
  static async listHolds(cartToken: string): Promise<ListHoldsResult> {
    return failClosed('listHolds', async () => {
      const batchIds = await redis.smembers(resvCartKey(cartToken));
      if (batchIds.length === 0) return { holds: [], soonestExpiresAt: null };

      const pipeline = redis.pipeline();
      for (const batchId of batchIds) {
        pipeline.get(resvHoldKey(batchId, cartToken));
        pipeline.hget(resvBatchKey(batchId), cartToken);
        pipeline.ttl(resvHoldKey(batchId, cartToken));
      }
      const results = (await pipeline.exec()) ?? [];

      const nowEpoch = Math.floor(Date.now() / 1000);
      const holds: Hold[] = [];
      const stale: string[] = [];

      batchIds.forEach((batchId, i) => {
        const holdVal = results[i * 3]?.[1] as string | null;
        const hashVal = results[i * 3 + 1]?.[1] as string | null;
        const ttl = Number(results[i * 3 + 2]?.[1]);

        if (holdVal === null || holdVal === undefined) {
          stale.push(batchId);
          return;
        }
        const quantity = Number.parseInt(holdVal, 10);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          stale.push(batchId);
          return;
        }
        const epoch =
          expiresAtFromHashValue(hashVal) ??
          (Number.isFinite(ttl) && ttl > 0 ? nowEpoch + ttl : nowEpoch);
        holds.push({ batchId, quantity, expiresAt: epochToIso(epoch) });
      });

      if (stale.length > 0) {
        const multi = redis.multi();
        for (const batchId of stale) {
          multi.srem(resvCartKey(cartToken), batchId);
          multi.hdel(resvBatchKey(batchId), cartToken);
        }
        await multi.exec();
      }

      const soonest = holds.reduce<string | null>((min, h) => {
        if (min === null || h.expiresAt < min) return h.expiresAt;
        return min;
      }, null);

      return { holds, soonestExpiresAt: soonest };
    });
  }

  /**
   * Release every hold belonging to a cart in one shot. Called by
   * `customer-order-lifecycle` as it decrements stock, so purchased units are
   * not double-counted against availability afterward. Best-effort: a failure
   * here must not fail an already-committed order, so callers swallow it.
   */
  static async releaseCartHolds(cartToken: string): Promise<void> {
    await failClosed('releaseCartHolds', async () => {
      const batchIds = await redis.smembers(resvCartKey(cartToken));
      const multi = redis.multi();
      for (const batchId of batchIds) {
        multi.del(resvHoldKey(batchId, cartToken));
        multi.hdel(resvBatchKey(batchId), cartToken);
      }
      multi.del(resvCartKey(cartToken));
      await multi.exec();
    });
  }
}
