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
const mockBatchAll = jest.fn().mockResolvedValue([]);
const mockOrderItemAll = jest.fn().mockResolvedValue([]);

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          where: () => ({
            first: mockProductFirst,
          }),
        },
        OrderItem: {
          where: () => ({ select: () => ({ all: mockOrderItemAll }) }),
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
                    return { all: () => mockBatchAll() };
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
const mockAssertSellable = jest.fn().mockResolvedValue(undefined);
const mockAssertMediaDeletion = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/products/sellability.service', () => ({
  assertProductSellable: (...args: unknown[]) => mockAssertSellable(...args),
  assertMediaDeletionKeepsSellable: (...args: unknown[]) => mockAssertMediaDeletion(...args),
}));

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

// fix-batch-delete-with-orders-guard: the list tells the page which rows have orders,
// so it can hide "Excluir" for them.
describe('GET /api/admin/batches — hasOrders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('flags only the batches an order item references, with one lookup for the page', async () => {
    mockBatchAll.mockResolvedValueOnce([
      { id: 'b1', productId: 'p1' },
      { id: 'b2', productId: 'p1' },
    ]);
    mockProductFirst.mockResolvedValue({ id: 'p1', name: 'Essência' });
    mockOrderItemAll.mockResolvedValueOnce([{ batchId: 'b2' }, { batchId: 'b2' }]);

    const req = { url: 'http://localhost:3000/api/admin/batches' } as unknown as NextRequest;
    const res = (await GET(req)) as unknown as { body: { data: { id: string; hasOrders: boolean }[] } };

    expect(res.body.data.map((b) => [b.id, b.hasOrders])).toEqual([['b1', false], ['b2', true]]);
    expect(mockOrderItemAll).toHaveBeenCalledTimes(1);
  });

  it('skips the order lookup for an empty page', async () => {
    const req = { url: 'http://localhost:3000/api/admin/batches' } as unknown as NextRequest;
    await GET(req);
    expect(mockOrderItemAll).not.toHaveBeenCalled();
  });
});

// product-media-required-to-sell: a batch is created sellable only for a product
// with complete media and fiscal fields.
describe('POST /api/admin/batches — sellability', () => {
  it('refuses a sellable batch for an incomplete product with the pt-BR reason', async () => {
    const { ConflictError } = jest.requireActual('@/lib/errors');
    mockProductFirst.mockResolvedValueOnce({ id: validBatch.productId });
    mockAssertSellable.mockRejectedValueOnce(new ConflictError('Para vender este produto, falta: a foto do catálogo.', 'PRODUCT_NOT_SELLABLE'));

    const res = (await POST(makeRequest({ ...validBatch, status: 'ACTIVE' }))) as unknown as { status: number; body: { error: string } };
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Para vender este produto, falta: a foto do catálogo.');
    expect(mockBatchCreate).not.toHaveBeenCalled();
  });

  it('does not check sellability for a DRAFT batch', async () => {
    mockProductFirst.mockResolvedValueOnce({ id: validBatch.productId });
    mockBatchCreate.mockResolvedValueOnce({ id: 'batch-1', ...validBatch });
    mockAssertSellable.mockClear();
    await POST(makeRequest({ ...validBatch, status: 'DRAFT' }));
    expect(mockAssertSellable).not.toHaveBeenCalled();
  });
});
