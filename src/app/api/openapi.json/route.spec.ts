/**
 * @jest-environment node
 */
import type { NextRequest } from 'next/server';
import { AuthenticationError } from '@/lib/errors';

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers: Headers;
    constructor(body?: unknown, init?: { status?: number; headers?: Record<string, string> }) {
      this.status = init?.status ?? 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
    async json() {
      return this.body;
    }
    static json(body: unknown, init?: { status?: number; headers?: Record<string, string> }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

const mockRequireAdmin = jest.fn();

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

import { GET } from './route';

function makeRequest(url: string): NextRequest {
  return {
    url,
    method: 'GET',
    headers: new Headers(),
  } as unknown as NextRequest;
}

describe('GET /api/openapi.json', () => {
  const originalEnv = process.env.APP_ENV;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    process.env.APP_ENV = originalEnv;
  });

  it('returns the OpenAPI 3.1 spec without requiring admin in APP_ENV=dev', async () => {
    process.env.APP_ENV = 'dev';
    const req = makeRequest('http://localhost:3000/api/openapi.json');

    const res = await GET(req);
    const body = (await res.json()) as { openapi: string; paths: Record<string, unknown> };

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(mockRequireAdmin).not.toHaveBeenCalled();
    expect(body.openapi).toBe('3.1.0');
    expect(body.paths['/api/orders']).toBeDefined();
  });

  it('requires an authenticated admin session outside dev', async () => {
    process.env.APP_ENV = 'production';
    mockRequireAdmin.mockRejectedValueOnce(new AuthenticationError('Não autenticado.'));
    const req = makeRequest('https://lojaessenciacosmica.com.br/api/openapi.json');

    const res = await GET(req);

    expect(res.status).toBe(401);
    expect(mockRequireAdmin).toHaveBeenCalledTimes(1);
  });

  it('returns 200 with private, no-store for an authenticated admin outside dev', async () => {
    process.env.APP_ENV = 'production';
    mockRequireAdmin.mockResolvedValueOnce({ userId: 'admin-1', role: 'ADMIN' });
    const req = makeRequest('https://lojaessenciacosmica.com.br/api/openapi.json');

    const res = await GET(req);
    const body = (await res.json()) as { openapi: string };

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(body.openapi).toBe('3.1.0');
  });
});
