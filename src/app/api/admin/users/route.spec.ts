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

const mockAggregate = jest.fn();
const mockAll = jest.fn();
const mockUserWhere = jest.fn();

jest.mock('@prisma/orm-postgres/orm-client', () => ({
  or: jest.fn(),
}));

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        User: {
          where: (...args: unknown[]) => {
            mockUserWhere(...args);
            const chain = {
              orderBy: () => chain,
              where: () => chain,
              aggregate: () => mockAggregate(),
              limit: () => chain,
              offset: () => chain,
              all: () => mockAll(),
            };
            return chain;
          },
        },
        Order: {
          where: () => ({
            groupBy: () => ({
              aggregate: async () => [],
            }),
          }),
        },
      },
    },
  },
}));

import { GET } from './route';
import type { NextRequest } from 'next/server';

function makeReq(query = ''): NextRequest {
  return { url: `http://localhost/api/admin/users${query}` } as unknown as NextRequest;
}

describe('GET /api/admin/users query validation', () => {
  beforeEach(() => {
    mockUserWhere.mockReset();
    mockAggregate.mockReset().mockResolvedValue({ count: 0 });
    mockAll.mockReset().mockResolvedValue([]);
  });

  it('applies default page=1 and limit=20', async () => {
    const res = await GET(makeReq()) as unknown as { status: number; body: { page: number; limit: number } };
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, limit: 20 });
  });

  it('rejects non-numeric page with 400 before hitting the database', async () => {
    const res = await GET(makeReq('?page=abc'));
    expect(res.status).toBe(400);
    expect(mockUserWhere).not.toHaveBeenCalled();
  });

  it('rejects oversized limit (>100) with 400 before hitting the database', async () => {
    const res = await GET(makeReq('?limit=101'));
    expect(res.status).toBe(400);
    expect(mockUserWhere).not.toHaveBeenCalled();
  });
});
