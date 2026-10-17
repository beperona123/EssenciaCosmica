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
const mockMediaCreate = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          where: () => ({
            first: mockProductFirst,
          }),
        },
        ProductMedia: {
          create: (...args: unknown[]) => mockMediaCreate(...args),
        },
      },
    },
  },
}));

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'admin' }),
}));

import { NextRequest } from 'next/server';
import { POST } from './route';

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/admin/products/prod-1/media'),
  } as unknown as NextRequest;
}

const context = { params: Promise.resolve({ id: 'prod-1' }) };

describe('POST /api/admin/products/[id]/media', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates media and calls invalidateCatalog with product id', async () => {
    mockProductFirst.mockResolvedValueOnce({ id: 'prod-1' });
    mockMediaCreate.mockResolvedValueOnce({ id: 'media-1', productId: 'prod-1', url: 'https://img.com/1.jpg' });

    const res = await POST(
      makeRequest({ url: 'https://img.com/1.jpg', mediaType: 'CATALOG_PHOTO', displayOrder: 1 }),
      context
    );
    expect(res.status).toBe(201);
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
  });

  it('does not call invalidateCatalog if product not found', async () => {
    mockProductFirst.mockResolvedValueOnce(null);

    const res = await POST(
      makeRequest({ url: 'https://img.com/1.jpg', mediaType: 'CATALOG_PHOTO', displayOrder: 1 }),
      context
    );
    expect(res.status).toBe(404);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
});
