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

const mockBatchFirst = jest.fn();
const mockBatchUpdate = jest.fn();
const mockBatchDelete = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Batch: {
          where: () => ({
            first: mockBatchFirst,
            update: mockBatchUpdate,
            delete: mockBatchDelete,
          }),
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
  resolveAutoSoldOut: (status: string) => status,
}));

import { NextRequest } from 'next/server';
const mockAssertSellable = jest.fn().mockResolvedValue(undefined);
const mockAssertMediaDeletion = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/products/sellability.service', () => ({
  assertProductSellable: (...args: unknown[]) => mockAssertSellable(...args),
  assertMediaDeletionKeepsSellable: (...args: unknown[]) => mockAssertMediaDeletion(...args),
}));

import { PATCH, DELETE } from './route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/admin/batches/batch-1'),
  } as unknown as NextRequest;
}

const context = { params: Promise.resolve({ id: 'batch-1' }) };

describe('/api/admin/batches/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('PATCH', () => {
    it('updates batch and calls invalidateCatalog with product id', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1', status: 'DRAFT', availableQuantity: 10 });
      mockBatchUpdate.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1', regularPrice: 200 });

      const res = await PATCH(makeRequest({ regularPrice: 200 }), context);
      expect(res.status).toBe(200);
      expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
      expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
    });

    it('does not call invalidateCatalog if batch not found', async () => {
      mockBatchFirst.mockResolvedValueOnce(null);

      const res = await PATCH(makeRequest({ regularPrice: 200 }), context);
      expect(res.status).toBe(404);
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });
  });

  describe('DELETE', () => {
    it('deletes batch and calls invalidateCatalog with product id', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1' });
      mockBatchDelete.mockResolvedValueOnce({});

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(200);
      expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
      expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
    });

    it('does not call invalidateCatalog if batch not found', async () => {
      mockBatchFirst.mockResolvedValueOnce(null);

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(404);
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });
  });
});

describe('PATCH /api/admin/batches/[id] — sellability (product-media-required-to-sell)', () => {
  it('refuses DRAFT → PRE_SALE for an incomplete product', async () => {
    const { ConflictError } = jest.requireActual('@/lib/errors');
    mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1', status: 'DRAFT', availableQuantity: 10 });
    mockAssertSellable.mockRejectedValueOnce(new ConflictError('Para vender este produto, falta: NCM.', 'PRODUCT_NOT_SELLABLE'));

    const res = (await PATCH(makeRequest({ status: 'PRE_SALE' }), context)) as unknown as { status: number };
    expect(res.status).toBe(409);
    expect(mockAssertSellable).toHaveBeenCalledWith('prod-1');
    expect(mockBatchUpdate).not.toHaveBeenCalled();
  });
});
