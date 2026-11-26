/** @jest-environment node */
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
    static json(body: unknown, init?: { status?: number; headers?: HeadersInit }) {
      return new MockNextResponse(body, init);
    }
    async json() {
      return this.body;
    }
  }
  return { NextResponse: MockNextResponse };
});

const mockGetStorefrontProduct = jest.fn();
jest.mock('@/services/products/storefront-product.service', () => ({
  getStorefrontProduct: (...args: unknown[]) => mockGetStorefrontProduct(...args),
}));

jest.mock('@/lib/adminGuard', () => ({
  assertStoreLaunched: jest.fn().mockResolvedValue(undefined),
}));

import type { NextRequest } from 'next/server';
import { GET } from './route';

function makeReq(path: string): NextRequest {
  return {
    url: `http://localhost${path}`,
    method: 'GET',
    headers: new Headers(),
  } as unknown as NextRequest;
}

describe('GET /api/products/[ref]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 404 NOT_FOUND without calling getStorefrontProduct when ref contains a NUL byte or control char', async () => {
    mockGetStorefrontProduct.mockResolvedValue(null);
    for (const ref of ['a\0b', 'a\nb', 'a'.repeat(201)]) {
      const res = await GET(makeReq(`/api/products/${encodeURIComponent(ref)}`), {
        params: Promise.resolve({ ref }),
      });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Produto não encontrado.', code: 'NOT_FOUND' });
    }
    expect(mockGetStorefrontProduct).not.toHaveBeenCalled();
  });

  it('delegates plausible refs to getStorefrontProduct', async () => {
    mockGetStorefrontProduct.mockResolvedValue({ id: 'p1', slug: 'desejo', name: 'Desejo' });
    const res = await GET(makeReq('/api/products/desejo'), { params: Promise.resolve({ ref: 'desejo' }) });
    expect(res.status).toBe(200);
    expect(mockGetStorefrontProduct).toHaveBeenCalledWith('desejo');
  });
});
