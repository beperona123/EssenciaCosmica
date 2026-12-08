jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers: Headers;
    constructor(body?: unknown, init?: { status?: number; headers?: HeadersInit }) {
      this.status = init?.status ?? 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
    clone() {
      return this;
    }
    async json() {
      return this.body;
    }
    static json(body: unknown, init?: { status?: number; headers?: HeadersInit }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

const mockCreate = jest.fn();
const mockFirst = jest.fn();
const mockUpdate = jest.fn();
const mockWhere = jest.fn((..._args: unknown[]) => ({ first: mockFirst, update: mockUpdate }));
const mockExecute = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        IdempotencyKey: {
          create: (...args: unknown[]) => mockCreate(...args),
          where: (...args: unknown[]) => mockWhere(...args),
        },
      },
    },
    raw: {
      sql: jest.fn(() => ({ affectedCount: () => ({ build: () => 'sql-plan' }) })),
    },
    runtime: () => ({ execute: mockExecute }),
  },
}));

import { NextResponse, type NextRequest } from 'next/server';
import { ConflictError, ValidationError } from '@/lib/errors';
import { canonicalizeJson, hashIdempotencyRequest, withIdempotency } from './idempotency';

const VALID_KEY = '11111111-1111-4111-8111-111111111111';

function makeReq(key?: string): NextRequest {
  const headers = new Headers();
  if (key !== undefined) headers.set('Idempotency-Key', key);
  return { headers } as unknown as NextRequest;
}

describe('idempotency helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExecute.mockResolvedValue({ affectedCount: 0 });
  });

  it('canonicalizes objects deterministically regardless of key order', () => {
    expect(canonicalizeJson({ b: 2, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":2}');
    expect(hashIdempotencyRequest('POST /api/orders', { b: 2, a: 1 })).toBe(
      hashIdempotencyRequest('POST /api/orders', { a: 1, b: 2 }),
    );
    expect(hashIdempotencyRequest('POST /api/orders', { a: 1 })).not.toBe(
      hashIdempotencyRequest('POST /api/orders/:id/pix', { a: 1 }),
    );
  });

  it('passes straight through without touching the DB when Idempotency-Key is absent', async () => {
    const handler = jest.fn().mockResolvedValue(NextResponse.json({ ok: true }, { status: 201 }));
    const res = await withIdempotency(makeReq(), 'user-1', 'POST /api/orders', { a: 1 }, handler);

    expect(res.status).toBe(201);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuses a non-UUID Idempotency-Key with 400 ValidationError and writes nothing', async () => {
    const handler = jest.fn();
    await expect(
      withIdempotency(makeReq('not-a-uuid'), 'user-1', 'POST /api/orders', { a: 1 }, handler),
    ).rejects.toThrow(ValidationError);

    expect(handler).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('stores a 2xx response and marks the row COMPLETED', async () => {
    mockCreate.mockResolvedValueOnce({ id: 'idem-1' });
    const handler = jest.fn().mockResolvedValue(NextResponse.json({ data: { id: 'order-1' } }, { status: 201 }));

    const res = await withIdempotency(makeReq(VALID_KEY), 'user-1', 'POST /api/orders', { a: 1 }, handler);

    expect(res.status).toBe(201);
    expect(mockUpdate).toHaveBeenCalledWith({
      state: 'COMPLETED',
      responseStatus: 201,
      responseBody: { data: { id: 'order-1' } },
    });
  });

  it('replays a completed response with Idempotency-Replayed: true without running the handler', async () => {
    mockCreate.mockRejectedValueOnce({ sqlState: '23505' });
    mockFirst.mockResolvedValueOnce({
      id: 'idem-1',
      requestHash: hashIdempotencyRequest('POST /api/orders', { a: 1 }),
      state: 'COMPLETED',
      responseStatus: 201,
      responseBody: { data: { id: 'order-1' } },
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const handler = jest.fn();

    const res = (await withIdempotency(
      makeReq(VALID_KEY),
      'user-1',
      'POST /api/orders',
      { a: 1 },
      handler,
    )) as unknown as { status: number; body: unknown; headers: Headers };

    expect(handler).not.toHaveBeenCalled();
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ data: { id: 'order-1' } });
    expect(res.headers.get('Idempotency-Replayed')).toBe('true');
  });

  it('refuses a reused key with a different body or endpoint with 409 IDEMPOTENCY_KEY_REUSED', async () => {
    mockCreate.mockRejectedValueOnce({ sqlState: '23505' });
    mockFirst.mockResolvedValueOnce({
      id: 'idem-1',
      requestHash: hashIdempotencyRequest('POST /api/orders', { a: 1 }),
      state: 'COMPLETED',
      responseStatus: 201,
      responseBody: { data: { id: 'order-1' } },
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    await expect(
      withIdempotency(makeReq(VALID_KEY), 'user-1', 'POST /api/orders', { a: 2 }, jest.fn()),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED', statusCode: 409 });
  });

  it('returns 409 IDEMPOTENCY_IN_PROGRESS with Retry-After when the first attempt is still running', async () => {
    mockCreate.mockRejectedValueOnce({ sqlState: '23505' });
    mockFirst.mockResolvedValueOnce({
      id: 'idem-1',
      requestHash: hashIdempotencyRequest('POST /api/orders', { a: 1 }),
      state: 'IN_PROGRESS',
      responseStatus: null,
      responseBody: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    const res = (await withIdempotency(
      makeReq(VALID_KEY),
      'user-1',
      'POST /api/orders',
      { a: 1 },
      jest.fn(),
    )) as unknown as { status: number; body: { code: string }; headers: Headers };

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('IDEMPOTENCY_IN_PROGRESS');
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('deletes the IN_PROGRESS row when the handler throws so the key can be retried', async () => {
    mockCreate.mockResolvedValueOnce({ id: 'idem-1' });
    const handler = jest.fn().mockRejectedValue(new ConflictError('Sem estoque', 'OUT_OF_STOCK'));

    await expect(
      withIdempotency(makeReq(VALID_KEY), 'user-1', 'POST /api/orders', { a: 1 }, handler),
    ).rejects.toThrow(ConflictError);

    expect(mockExecute).toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
