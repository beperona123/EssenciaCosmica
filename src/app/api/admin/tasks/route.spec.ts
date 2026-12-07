/**
 * @jest-environment node
 */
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

jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ userId: 'admin-1', role: 'ADMIN' }),
}));

const mockList = jest.fn();
jest.mock('@/services/admin/admin-task.service', () => ({
  AdminTaskService: {
    list: (...args: unknown[]) => mockList(...args),
  },
}));

import { GET } from './route';
import type { NextRequest } from 'next/server';

function makeReq(query = ''): NextRequest {
  return { url: `http://localhost/api/admin/tasks${query}` } as unknown as NextRequest;
}

describe('GET /api/admin/tasks query validation', () => {
  beforeEach(() => {
    mockList.mockReset().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 });
  });

  it('applies default page=1 and limit=20 when no query params are given', async () => {
    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    expect(mockList).toHaveBeenCalledWith({ status: undefined, type: undefined, page: 1, limit: 20 });
  });

  it('rejects non-numeric page with 400 without calling AdminTaskService.list', async () => {
    const res = await GET(makeReq('?page=abc'));
    expect(res.status).toBe(400);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('rejects oversized limit (>100) with 400', async () => {
    const res = await GET(makeReq('?limit=500'));
    expect(res.status).toBe(400);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('rejects unknown status with 400 without calling AdminTaskService.list', async () => {
    const res = await GET(makeReq('?status=BOGUS'));
    expect(res.status).toBe(400);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('rejects unknown type with 400 without calling AdminTaskService.list', async () => {
    const res = await GET(makeReq('?type=UNKNOWN_TYPE'));
    expect(res.status).toBe(400);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('accepts valid status, type, page and limit', async () => {
    const res = await GET(makeReq('?status=OPEN&type=NFE_EMISSION_FAILED&page=2&limit=50'));
    expect(res.status).toBe(200);
    expect(mockList).toHaveBeenCalledWith({
      status: 'OPEN',
      type: 'NFE_EMISSION_FAILED',
      page: 2,
      limit: 50,
    });
  });
});
