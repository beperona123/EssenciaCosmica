/**
 * @jest-environment node
 */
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

const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: {
    runtime: () => ({ query: mockQuery, execute: mockExecute }),
  },
}));

const mockPing = jest.fn();
jest.mock('@/lib/redis', () => ({
  redis: { ping: mockPing },
}));

import { NextRequest } from 'next/server';
import { GET } from './route';

function makeRequest() {
  return {
    method: 'GET',
    url: 'http://localhost:3000/api/health/live',
    headers: new Headers(),
    nextUrl: new URL('http://localhost:3000/api/health/live'),
  } as unknown as NextRequest;
}

describe('GET /api/health/live', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockRejectedValue(new Error('DB must not be called'));
    mockPing.mockRejectedValue(new Error('Redis must not be called'));
  });

  it('returns 200 ok with Cache-Control no-store without touching database or Redis', async () => {
    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: unknown;
      headers: Headers;
    };

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockPing).not.toHaveBeenCalled();
  });
});
