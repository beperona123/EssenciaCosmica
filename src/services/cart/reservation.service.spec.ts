import { ServiceUnavailableError, NotFoundError } from '@/lib/errors';

const redisMock = {
  hgetall: jest.fn(),
  hdel: jest.fn(),
  smembers: jest.fn(),
  eval: jest.fn(),
  pipeline: jest.fn(),
  multi: jest.fn(),
  get: jest.fn(),
};

jest.mock('@/lib/redis', () => ({ redis: redisMock }));

const batchFirst = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Batch: { where: jest.fn(() => ({ first: batchFirst })) },
      },
    },
  },
}));

import { ReservationService } from './reservation.service';
import { CART_RESERVATION_TTL_SECONDS } from '@/lib/constants/cart-reservation';

/** Minimal chainable pipeline/multi double whose `exec` yields `queued`. */
function fakeChain(queued: Array<[unknown, unknown]>) {
  const chain: Record<string, unknown> = {};
  for (const method of ['exists', 'get', 'hget', 'ttl', 'del', 'hdel', 'srem']) {
    chain[method] = jest.fn(() => chain);
  }
  chain.exec = jest.fn().mockResolvedValue(queued);
  return chain;
}

beforeEach(() => {
  jest.clearAllMocks();
  batchFirst.mockResolvedValue({ availableQuantity: 10, status: 'ACTIVE' });
  redisMock.multi.mockReturnValue(fakeChain([]));
});

describe('ReservationService.grant', () => {
  it('releases the hold on quantity 0 without touching Batch or the Lua script', async () => {
    const chain = fakeChain([]);
    redisMock.multi.mockReturnValue(chain);

    const result = await ReservationService.grant('cart-1', 'user-1', 'batch-1', 0);

    expect(result).toEqual({ granted: 0, requested: 0, expiresAt: null });
    expect(chain.del).toHaveBeenCalledWith('resv:hold:batch-1:cart-1');
    expect(chain.hdel).toHaveBeenCalledWith('resv:batch:batch-1', 'cart-1');
    expect(chain.srem).toHaveBeenCalledWith('resv:cart:cart-1', 'batch-1');
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  // fix-sold-out-batch-still-sells (U-08): a batch that is not PRE_SALE/ACTIVE
  // takes no hold, whatever stock it still records; the cart's own hold goes.
  it.each(['SOLD_OUT', 'DRAFT'])('grants nothing on a %s batch and drops the cart\'s hold', async (status) => {
    batchFirst.mockResolvedValue({ availableQuantity: 25, status });
    const chain = fakeChain([]);
    redisMock.multi.mockReturnValue(chain);

    const result = await ReservationService.grant('cart-1', 'user-1', 'batch-1', 2);

    expect(result).toEqual({ granted: 0, requested: 2, expiresAt: null });
    expect(redisMock.eval).not.toHaveBeenCalled();
    expect(chain.del).toHaveBeenCalled();
  });

  it('returns a full grant with an ISO expiresAt', async () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 900;
    redisMock.eval.mockResolvedValue([2, expiresAt]);

    const result = await ReservationService.grant('cart-1', 'user-1', 'batch-1', 2);

    expect(result.granted).toBe(2);
    expect(result.requested).toBe(2);
    expect(result.expiresAt).toBe(new Date(expiresAt * 1000).toISOString());
  });

  it('surfaces a clamped grant (granted < requested)', async () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 900;
    redisMock.eval.mockResolvedValue([5, expiresAt]);

    const result = await ReservationService.grant('cart-1', null, 'batch-1', 8);

    expect(result).toMatchObject({ granted: 5, requested: 8 });
    expect(result.expiresAt).not.toBeNull();
  });

  it('returns expiresAt null when nothing could be granted', async () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 900;
    redisMock.eval.mockResolvedValue([0, expiresAt]);

    const result = await ReservationService.grant('cart-1', null, 'batch-1', 3);

    expect(result).toEqual({ granted: 0, requested: 3, expiresAt: null });
  });

  it('passes the batch availableQuantity and userId through to the script', async () => {
    batchFirst.mockResolvedValue({ availableQuantity: 42, status: 'ACTIVE' });
    redisMock.eval.mockResolvedValue([1, 123]);

    await ReservationService.grant('cart-9', 'user-9', 'batch-9', 1);

    const argv = redisMock.eval.mock.calls[0];
    expect(argv).toEqual(
      expect.arrayContaining(['resv:batch:batch-9', 'resv:cart:cart-9', '42', 'user-9']),
    );
  });

  it('fails closed (503) when Redis throws', async () => {
    redisMock.eval.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(ReservationService.grant('cart-1', null, 'batch-1', 1)).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });

  it('a Redis failure carries the stock copy for the buyer and keeps the driver error internal', async () => {
    const driverError = new Error('ECONNREFUSED 127.0.0.1:6379');
    redisMock.eval.mockRejectedValue(driverError);

    const error = await ReservationService.grant('cart-1', null, 'batch-1', 1).catch((e) => e);

    expect(error.userMessage).toBe('Não foi possível reservar o estoque agora. Tente novamente.');
    expect(error.cause).toBe(driverError);
  });

  it('rejects an unknown batch with NotFoundError, not a 503', async () => {
    batchFirst.mockResolvedValue(null);
    await expect(ReservationService.grant('cart-1', null, 'missing', 1)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('rejects a non-integer quantity', async () => {
    await expect(ReservationService.grant('cart-1', null, 'batch-1', 1.5)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('ReservationService.listHolds', () => {
  it('returns the empty shape when the cart set is empty', async () => {
    redisMock.smembers.mockResolvedValue([]);
    const result = await ReservationService.listHolds('cart-1');
    expect(result).toEqual({ holds: [], soonestExpiresAt: null });
  });

  it('maps live holds and reports the soonest expiry', async () => {
    redisMock.smembers.mockResolvedValue(['b1', 'b2']);
    const soon = Math.floor(Date.now() / 1000) + 300;
    const later = Math.floor(Date.now() / 1000) + 480;
    redisMock.pipeline.mockReturnValue(
      fakeChain([
        [null, '2'],
        [null, `2:${later}:user-1`],
        [null, 480],
        [null, '1'],
        [null, `1:${soon}:user-1`],
        [null, 300],
      ]),
    );

    const result = await ReservationService.listHolds('cart-1');

    expect(result.holds).toEqual([
      { batchId: 'b1', quantity: 2, expiresAt: new Date(later * 1000).toISOString() },
      { batchId: 'b2', quantity: 1, expiresAt: new Date(soon * 1000).toISOString() },
    ]);
    expect(result.soonestExpiresAt).toBe(new Date(soon * 1000).toISOString());
  });

  it('prunes and skips a set member whose shadow key is gone', async () => {
    redisMock.smembers.mockResolvedValue(['dead']);
    redisMock.pipeline.mockReturnValue(fakeChain([[null, null], [null, null], [null, -2]]));
    const multi = fakeChain([]);
    redisMock.multi.mockReturnValue(multi);

    const result = await ReservationService.listHolds('cart-1');

    expect(result).toEqual({ holds: [], soonestExpiresAt: null });
    expect(multi.srem).toHaveBeenCalledWith('resv:cart:cart-1', 'dead');
  });

  it('fails closed (503) when Redis throws', async () => {
    redisMock.smembers.mockRejectedValue(new Error('down'));
    await expect(ReservationService.listHolds('cart-1')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });
});

describe('ReservationService.availableToPromise', () => {
  it('subtracts other carts’ live holds but not the requesting cart’s', async () => {
    redisMock.hgetall.mockResolvedValue({ other: '4:0:u', me: '3:0:u' });
    redisMock.pipeline.mockReturnValue(fakeChain([[null, 1], [null, 1]]));
    batchFirst.mockResolvedValue({ availableQuantity: 10, status: 'ACTIVE' });

    const atp = await ReservationService.availableToPromise('batch-1', 'me');
    expect(atp).toBe(6);
  });

  it('ignores (and sweeps) expired holds', async () => {
    redisMock.hgetall.mockResolvedValue({ ghost: '9:0:u' });
    redisMock.pipeline.mockReturnValue(fakeChain([[null, 0]]));
    redisMock.hdel.mockResolvedValue(1);
    batchFirst.mockResolvedValue({ availableQuantity: 10, status: 'ACTIVE' });

    const atp = await ReservationService.availableToPromise('batch-1', 'me');
    expect(atp).toBe(10);
    expect(redisMock.hdel).toHaveBeenCalledWith('resv:batch:batch-1', 'ghost');
  });

  it('never returns a negative number', async () => {
    redisMock.hgetall.mockResolvedValue({ other: '99:0:u' });
    redisMock.pipeline.mockReturnValue(fakeChain([[null, 1]]));
    batchFirst.mockResolvedValue({ availableQuantity: 10, status: 'ACTIVE' });

    expect(await ReservationService.availableToPromise('batch-1', 'me')).toBe(0);
  });

  it('fails closed (503) when Redis throws', async () => {
    redisMock.hgetall.mockRejectedValue(new Error('down'));
    await expect(ReservationService.availableToPromise('batch-1')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });
});

describe('ReservationService.refreshAll', () => {
  it('runs the refresh script against the cart set key', async () => {
    redisMock.eval.mockResolvedValue(123);
    await ReservationService.refreshAll('cart-7');
    expect(redisMock.eval).toHaveBeenCalledWith(
      expect.stringContaining('SMEMBERS'),
      1,
      'resv:cart:cart-7',
      'cart-7',
      String(CART_RESERVATION_TTL_SECONDS),
    );
  });

  it('fails closed (503) when Redis throws', async () => {
    redisMock.eval.mockRejectedValue(new Error('down'));
    await expect(ReservationService.refreshAll('cart-7')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });
});
