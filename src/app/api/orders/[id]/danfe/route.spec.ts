jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers: Headers;
    constructor(body?: unknown, init?: { status?: number; headers?: Record<string, string> | Headers }) {
      this.status = init?.status ?? 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
    static json(body: unknown, init?: { status?: number; headers?: Record<string, string> | Headers }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import type { NextRequest } from 'next/server';
import { AuthenticationError, NotFoundError } from '@/lib/errors';

const mockRequireAuth = jest.fn();
jest.mock('@/lib/authGuard', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

const mockGetCustomerDanfeDownload = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: {
    getCustomerDanfeDownload: (...args: unknown[]) => mockGetCustomerDanfeDownload(...args),
  },
}));

import { GET } from './route';

function makeRequest(url = 'http://localhost/api/orders/order-1/danfe'): NextRequest {
  return {
    method: 'GET',
    url,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL(url),
  } as unknown as NextRequest;
}

describe('GET /api/orders/[id]/danfe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ userId: 'user-1', role: 'CUSTOMER' });
  });

  it('streams the decrypted DANFE PDF with private, no-store for the owning customer', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 customer danfe', 'utf8');
    mockGetCustomerDanfeDownload.mockResolvedValue({
      body: pdfBytes,
      contentType: 'application/pdf',
      filename: 'danfe-chave123.pdf',
    });

    const res = (await GET(makeRequest(), {
      params: Promise.resolve({ id: 'order-1' }),
    })) as unknown as { status: number; body: Uint8Array; headers: Headers };

    expect(res.status).toBe(200);
    expect(Buffer.from(res.body)).toEqual(pdfBytes);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mockGetCustomerDanfeDownload).toHaveBeenCalledWith('user-1', 'order-1');
  });

  it('returns 404 when the order belongs to another customer or is unavailable', async () => {
    mockGetCustomerDanfeDownload.mockRejectedValue(new NotFoundError('Pedido não encontrado.'));

    const res = (await GET(makeRequest('http://localhost/api/orders/other-order/danfe'), {
      params: Promise.resolve({ id: 'other-order' }),
    })) as unknown as { status: number };

    expect(res.status).toBe(404);
    expect(mockGetCustomerDanfeDownload).toHaveBeenCalledWith('user-1', 'other-order');
  });

  it('returns 401 when unauthenticated', async () => {
    mockRequireAuth.mockRejectedValue(new AuthenticationError('Autenticação necessária.', 'TOKEN_EXPIRED'));

    const res = (await GET(makeRequest(), {
      params: Promise.resolve({ id: 'order-1' }),
    })) as unknown as { status: number };

    expect(res.status).toBe(401);
    expect(mockGetCustomerDanfeDownload).not.toHaveBeenCalled();
  });
});
