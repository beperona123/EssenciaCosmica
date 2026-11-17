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

const mockProductFirst = jest.fn();
const mockBatchCreate = jest.fn();
const mockBatchLimit = jest.fn();
const mockBatchOffset = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          where: () => ({
            first: mockProductFirst,
          }),
        },
        Batch: {
          create: (...args: unknown[]) => mockBatchCreate(...args),
          orderBy: () => {
            const query = {
              where: () => query,
              aggregate: async () => ({ count: 0 }),
              limit: (n: number) => {
                mockBatchLimit(n);
                return {
                  offset: (o: number) => {
                    mockBatchOffset(o);
                    return { all: async () => [] };
                  },
                };
              },
            };
            return query;
          },
        },
      },
    },
  },
}));

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'admin' }),
}));

jest.mock('@/services/batches/batch-status.service', () => ({
  hasConflictingSellableBatch: jest.fn().mockResolvedValue(false),
}));

import { NextRequest } from 'next/server';
import { GET, POST } from './route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/admin/batches'),
  } as unknown as NextRequest;
}

const validBatch = {
  productId: '123e4567-e89b-12d3-a456-426614174000',
  totalQuantity: 100,
  availableQuantity: 100,
  regularPrice: 150,
  status: 'DRAFT' as const,
};

describe('POST /api/admin/batches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates batch and calls invalidateCatalog with product id', async () => {
    mockProductFirst.mockResolvedValueOnce({ id: validBatch.productId });
    mockBatchCreate.mockResolvedValueOnce({ id: 'batch-1', ...validBatch });

    const res = await POST(makeRequest(validBatch));
    expect(res.status).toBe(201);
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(validBatch.productId);
  });

  it('does not call invalidateCatalog if product not found', async () => {
    mockProductFirst.mockResolvedValueOnce(null);

    const res = await POST(makeRequest(validBatch));
    expect(res.status).toBe(404);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
});

// AD29 (fix-admin-session-api-refresh): `?page=abc` produced NaN limit/offset and a failed first load.
describe('GET /api/admin/batches — pagination params', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['page=abc&limit=xyz', 20, 0],
    ['page=&limit=', 20, 0],
    ['page=2&limit=10', 10, 10],
  ])('?%s queries limit %i offset %i', async (query, limit, offset) => {
    const req = { url: `http://localhost:3000/api/admin/batches?${query}` } as unknown as NextRequest;
    const res = (await GET(req)) as unknown as { status: number };
    expect(res.status).toBe(200);
    expect(mockBatchLimit).toHaveBeenCalledWith(limit);
    expect(mockBatchOffset).toHaveBeenCalledWith(offset);
  });
});
