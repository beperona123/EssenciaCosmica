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

const mockDeleteProduct = jest.fn();
jest.mock('@/services/products/product.service', () => ({
  deleteProduct: (...args: unknown[]) => mockDeleteProduct(...args),
}));

const mockProductFirst = jest.fn();
const mockProductUpdate = jest.fn();
const mockProductDelete = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          where: () => ({
            first: mockProductFirst,
            update: mockProductUpdate,
            delete: mockProductDelete,
          }),
        },
      },
    },
  },
}));

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'admin' }),
}));

jest.mock('@/services/products/category.service', () => ({
  assertActiveCategory: jest.fn().mockResolvedValue({ ok: true, value: { id: 'cat-1', name: 'Óleo' } }),
}));

import { NextRequest } from 'next/server';
import { PATCH, DELETE } from './route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/admin/products/prod-1'),
  } as unknown as NextRequest;
}

const context = { params: Promise.resolve({ id: 'prod-1' }) };

describe('/api/admin/products/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('PATCH', () => {
    it('updates product and calls invalidateCatalog with product id', async () => {
      mockProductFirst.mockResolvedValueOnce({ id: 'prod-1', categoryId: 'cat-1', name: 'Original' });
      mockProductUpdate.mockResolvedValueOnce({ id: 'prod-1', name: 'Atualizado' });

      const res = await PATCH(makeRequest({ name: 'Atualizado' }), context);
      expect(res.status).toBe(200);
      expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
      expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
    });

    it('does not call invalidateCatalog if product not found', async () => {
      mockProductFirst.mockResolvedValueOnce(null);

      const res = await PATCH(makeRequest({ name: 'Atualizado' }), context);
      expect(res.status).toBe(404);
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });
  });

  describe('DELETE', () => {
    it('deletes product via deleteProduct service', async () => {
      mockDeleteProduct.mockResolvedValueOnce(undefined);

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(200);
      expect(mockDeleteProduct).toHaveBeenCalledWith('prod-1');
    });

    it('returns error status if deleteProduct throws', async () => {
      const { NotFoundError } = await import('@/lib/errors');
      mockDeleteProduct.mockRejectedValueOnce(new NotFoundError('Produto não encontrado.'));

      const res = await DELETE(makeRequest({}), context);
      expect(res.status).toBe(404);
    });
  });
});
