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
import { AuthenticationError, AuthorizationError, NotFoundError } from '@/lib/errors';

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

const mockGetAdminFileDownload = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: {
    getAdminFileDownload: (...args: unknown[]) => mockGetAdminFileDownload(...args),
  },
}));

import { GET } from './route';

function makeRequest(url: string): NextRequest {
  return {
    method: 'GET',
    url,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL(url),
  } as unknown as NextRequest;
}

describe('GET /api/admin/orders/[id]/nfe/download', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ userId: 'admin-1' });
  });

  it('streams the decrypted XML with private, no-store cache headers for an admin', async () => {
    const xmlBytes = Buffer.from('<nfeProc>decrypted-xml</nfeProc>', 'utf8');
    mockGetAdminFileDownload.mockResolvedValue({
      body: xmlBytes,
      contentType: 'application/xml',
      filename: 'nfe-chave123.xml',
    });

    const res = (await GET(
      makeRequest('http://localhost/api/admin/orders/order-1/nfe/download?type=xml'),
      { params: Promise.resolve({ id: 'order-1' }) },
    )) as unknown as { status: number; body: Uint8Array; headers: Headers };

    expect(res.status).toBe(200);
    expect(Buffer.from(res.body)).toEqual(xmlBytes);
    expect(res.headers.get('Content-Type')).toBe('application/xml');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toContain('nfe-chave123.xml');
    expect(mockGetAdminFileDownload).toHaveBeenCalledWith('order-1', 'xml', undefined);
  });

  it('streams the decrypted DANFE PDF and forwards optional documentId', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 decrypted', 'utf8');
    mockGetAdminFileDownload.mockResolvedValue({
      body: pdfBytes,
      contentType: 'application/pdf',
      filename: 'danfe-chave123.pdf',
    });

    const res = (await GET(
      makeRequest('http://localhost/api/admin/orders/order-1/nfe/download?type=danfe&documentId=doc-9'),
      { params: Promise.resolve({ id: 'order-1' }) },
    )) as unknown as { status: number; body: Uint8Array; headers: Headers };

    expect(res.status).toBe(200);
    expect(Buffer.from(res.body)).toEqual(pdfBytes);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mockGetAdminFileDownload).toHaveBeenCalledWith('order-1', 'danfe', 'doc-9');
  });

  it('returns 403 when called by a non-admin', async () => {
    mockRequireAdmin.mockRejectedValue(new AuthorizationError('Acesso não autorizado.'));

    const res = (await GET(
      makeRequest('http://localhost/api/admin/orders/order-1/nfe/download?type=xml'),
      { params: Promise.resolve({ id: 'order-1' }) },
    )) as unknown as { status: number };

    expect(res.status).toBe(403);
    expect(mockGetAdminFileDownload).not.toHaveBeenCalled();
  });

  it('returns 401 when unauthenticated', async () => {
    mockRequireAdmin.mockRejectedValue(new AuthenticationError('Sessão expirada.', 'TOKEN_EXPIRED'));

    const res = (await GET(
      makeRequest('http://localhost/api/admin/orders/order-1/nfe/download?type=xml'),
      { params: Promise.resolve({ id: 'order-1' }) },
    )) as unknown as { status: number };

    expect(res.status).toBe(401);
    expect(mockGetAdminFileDownload).not.toHaveBeenCalled();
  });

  it('returns 400 when type query parameter is invalid or missing', async () => {
    const res = (await GET(
      makeRequest('http://localhost/api/admin/orders/order-1/nfe/download?type=txt'),
      { params: Promise.resolve({ id: 'order-1' }) },
    )) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockGetAdminFileDownload).not.toHaveBeenCalled();
  });

  it('returns 404 when the fiscal file does not exist', async () => {
    mockGetAdminFileDownload.mockRejectedValue(new NotFoundError('Arquivo fiscal não encontrado.'));

    const res = (await GET(
      makeRequest('http://localhost/api/admin/orders/order-1/nfe/download?type=xml'),
      { params: Promise.resolve({ id: 'order-1' }) },
    )) as unknown as { status: number };

    expect(res.status).toBe(404);
  });
});
