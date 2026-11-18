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

const mockMediaFirst = jest.fn();
const mockMediaUpdate = jest.fn();
const mockMediaDelete = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        ProductMedia: {
          where: () => ({
            first: mockMediaFirst,
            update: mockMediaUpdate,
            delete: mockMediaDelete,
          }),
        },
      },
    },
  },
}));

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'admin' }),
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
    nextUrl: new URL('http://localhost:3000/api/admin/products/prod-1/media/media-1'),
  } as unknown as NextRequest;
}

const context = { params: Promise.resolve({ id: 'prod-1', mediaId: 'media-1' }) };

describe('/api/admin/products/[id]/media/[mediaId]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('PATCH', () => {
    it('updates media and calls invalidateCatalog with product id', async () => {
      mockMediaFirst.mockResolvedValueOnce({ id: 'media-1', productId: 'prod-1' });
      mockMediaUpdate.mockResolvedValueOnce({ id: 'media-1', productId: 'prod-1', displayOrder: 2 });

      const res = await PATCH(makeRequest({ displayOrder: 2 }), context);
      expect(res.status).toBe(200);
      expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
      expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
    });

    it('does not call invalidateCatalog if media not found', async () => {
      mockMediaFirst.mockResolvedValueOnce(null);

      const res = await PATCH(makeRequest({ displayOrder: 2 }), context);
      expect(res.status).toBe(404);
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });
  });

  describe('DELETE', () => {
    it('deletes media and calls invalidateCatalog with product id', async () => {
      mockMediaFirst.mockResolvedValueOnce({ id: 'media-1', productId: 'prod-1' });
      mockMediaDelete.mockResolvedValueOnce({});

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(200);
      expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
      expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
    });

    it('does not call invalidateCatalog if media not found', async () => {
      mockMediaFirst.mockResolvedValueOnce(null);

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(404);
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });
  });
});

