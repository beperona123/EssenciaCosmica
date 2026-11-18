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
  }
  return { NextResponse: MockNextResponse };
});

const mockIsLaunched = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  isStoreLaunched: () => mockIsLaunched(),
}));

import type { NextRequest } from 'next/server';
import { GET } from './route';

const req = { url: 'http://localhost/api/store/status', nextUrl: new URL('http://localhost/api/store/status'), headers: new Headers() } as unknown as NextRequest;

// product-media-required-to-sell AD34: the storefront tells a pre-launch viewer
// (only admins and allowlisted IPs get past the gate) that only they see it.
describe('GET /api/store/status', () => {
  it.each([true, false])('answers isLaunched %s', async (launched) => {
    mockIsLaunched.mockResolvedValueOnce(launched);
    const res = (await GET(req, { params: Promise.resolve({}) })) as unknown as { status: number; body: { data: { isLaunched: boolean } } };
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ isLaunched: launched });
  });
});
