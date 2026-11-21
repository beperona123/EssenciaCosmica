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
const mockOrderItemFirst = jest.fn().mockResolvedValue(null);

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        OrderItem: {
          where: () => ({ first: mockOrderItemFirst }),
        },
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
    mockOrderItemFirst.mockResolvedValue(null);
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

    it('clears the system sold-out marker when the admin sets a status (fix-order-zero-stock-marks-sold-out)', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1', status: 'ACTIVE', availableQuantity: 4 });
      mockBatchUpdate.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1', status: 'SOLD_OUT' });

      await PATCH(makeRequest({ status: 'SOLD_OUT' }), context);

      expect(mockBatchUpdate).toHaveBeenCalledWith(expect.objectContaining({ autoSoldOutAt: null }));
    });

    it('leaves the marker alone when no status is sent', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1', status: 'DRAFT', availableQuantity: 10 });
      mockBatchUpdate.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1' });

      await PATCH(makeRequest({ regularPrice: 200 }), context);

      expect(mockBatchUpdate.mock.calls[0]![0]).not.toHaveProperty('autoSoldOutAt');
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

    it('refuses a batch that an order item references: 409 BATCH_HAS_ORDERS, nothing deleted', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1' });
      mockOrderItemFirst.mockResolvedValueOnce({ id: 'item-1' });

      const res = (await DELETE(makeRequest({}), context)) as unknown as { status: number; body: { error?: { code?: string; message?: string } } };
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain('BATCH_HAS_ORDERS');
      expect(JSON.stringify(res.body)).toContain('marque-o como esgotado');
      expect(mockBatchDelete).not.toHaveBeenCalled();
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });

    it('maps an FK violation raised by the delete (order created in between) to the same 409', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1' });
      mockBatchDelete.mockRejectedValueOnce(Object.assign(new Error('violates foreign key'), { sqlState: '23503', constraint: 'OrderItem_batchId_fkey' }));

      const res = (await DELETE(makeRequest({}), context)) as unknown as { status: number; body: unknown };
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain('BATCH_HAS_ORDERS');
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });

    it('does not blame orders for a foreign key violation on another constraint', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1' });
      mockBatchDelete.mockRejectedValueOnce(Object.assign(new Error('violates foreign key'), { sqlState: '23503', constraint: 'Other_batchId_fkey' }));

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(500);
    });

    it('does not swallow other delete failures', async () => {
      mockBatchFirst.mockResolvedValueOnce({ id: 'batch-1', productId: 'prod-1' });
      mockBatchDelete.mockRejectedValueOnce(new Error('connection reset'));

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(500);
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
