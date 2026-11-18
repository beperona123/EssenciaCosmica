jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers: Headers;
    constructor(body?: unknown, init?: { status?: number; headers?: Headers }) {
      this.status = init?.status ?? 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

const mockInvalidateCatalog = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/cache/catalogCache', () => ({
  invalidateCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

const mockBatchWhere = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Batch: {
          where: (...args: unknown[]) => mockBatchWhere(...args),
        },
      },
    },
  },
}));

jest.mock('@/services/batches/batch-status.service', () => ({
  hasConflictingSellableBatch: jest.fn().mockResolvedValue(false),
  selectDueForLaunch: (batches: unknown[]) => batches,
  planLaunchSweep: (batches: Array<{ id: string }>) => batches.map((b) => ({ batchId: b.id, toStatus: 'ACTIVE' })),
}));

import { NextRequest } from 'next/server';
import { GET } from './route';

function makeRequest(secret?: string) {
  const headers = new Headers();
  if (secret) headers.set('authorization', `Bearer ${secret}`);
  return {
    headers,
    nextUrl: new URL('http://localhost:3000/api/cron/batch-launch-sweep'),
  } as unknown as NextRequest;
}

/** `Batch.where({ id, status }).where(...).updateAll(...)` resolving to the rows actually written. */
function guardedWrite(rows: unknown[] | Error) {
  const updateAll = jest.fn().mockImplementation(async () => {
    if (rows instanceof Error) throw rows;
    return rows;
  });
  return { where: jest.fn().mockReturnValue({ updateAll }), updateAll };
}

describe('GET /api/cron/batch-launch-sweep', () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CRON_SECRET = 'test-cron-secret';
  });

  afterAll(() => {
    process.env.CRON_SECRET = originalSecret;
  });

  it('advances due batches and calls invalidateCatalog with affected product IDs', async () => {
    // 1. db.orm.public.Batch.where({ status: 'PRE_SALE' }).all()
    mockBatchWhere.mockReturnValueOnce({
      all: jest.fn().mockResolvedValue([
        { id: 'b-1', productId: 'prod-1', status: 'PRE_SALE' },
        { id: 'b-2', productId: 'prod-2', status: 'PRE_SALE' },
      ]),
    });
    // 2. guarded write for b-1, 3. for b-2 (one row written each)
    mockBatchWhere.mockReturnValueOnce(guardedWrite([{ id: 'b-1' }]));
    mockBatchWhere.mockReturnValueOnce(guardedWrite([{ id: 'b-2' }]));

    const res = await GET(makeRequest('test-cron-secret'));
    expect(res.status).toBe(200);
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-1', 'prod-2']);
  });

  it('skips a batch whose guarded write touched no row (concurrent sweep, admin edit, or a sale emptied it) and does not invalidate for it', async () => {
    mockBatchWhere.mockReturnValueOnce({
      all: jest.fn().mockResolvedValue([{ id: 'b-1', productId: 'prod-1', status: 'PRE_SALE' }]),
    });
    mockBatchWhere.mockReturnValueOnce(guardedWrite([]));

    const res = await GET(makeRequest('test-cron-secret'));

    expect((res as unknown as { body: { data: unknown } }).body.data).toEqual({ checked: 1, advanced: 0, skipped: 1 });
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('logs and skips a row whose write fails (e.g. a unique-index error) and still advances the others', async () => {
    mockBatchWhere.mockReturnValueOnce({
      all: jest.fn().mockResolvedValue([
        { id: 'b-1', productId: 'prod-1', status: 'PRE_SALE' },
        { id: 'b-2', productId: 'prod-2', status: 'PRE_SALE' },
      ]),
    });
    mockBatchWhere.mockReturnValueOnce(guardedWrite(new Error('duplicate key value violates unique constraint')));
    mockBatchWhere.mockReturnValueOnce(guardedWrite([{ id: 'b-2' }]));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await GET(makeRequest('test-cron-secret'));

    expect((res as unknown as { body: { data: unknown } }).body.data).toEqual({ checked: 2, advanced: 1, skipped: 1 });
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-2']);
    errorSpy.mockRestore();
  });

  it('does not call invalidateCatalog when no batches are due or advanced', async () => {
    mockBatchWhere.mockReturnValueOnce({
      all: jest.fn().mockResolvedValue([]),
    });

    const res = await GET(makeRequest('test-cron-secret'));
    expect(res.status).toBe(200);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('does not call invalidateCatalog on unauthorized request', async () => {
    const res = await GET(makeRequest('wrong-secret'));
    expect(res.status).toBe(401);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
});
