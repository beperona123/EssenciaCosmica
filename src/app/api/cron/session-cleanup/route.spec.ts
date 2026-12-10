const mockRequireCronAuth = jest.fn();
jest.mock('@/lib/cronAuth', () => ({
  requireCronAuth: (req: unknown) => mockRequireCronAuth(req),
}));

const mockDeleteAndCount = jest.fn();
const mockWhere = jest.fn<{ deleteAndCount: jest.Mock }, unknown[]>(() => ({
  deleteAndCount: mockDeleteAndCount,
}));
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Session: {
          where: (...args: unknown[]) => mockWhere(...args),
        },
      },
    },
  },
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    private body: unknown;
    constructor(body?: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    async json() {
      return this.body;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import { AuthorizationError } from '@/lib/errors';
import { GET } from './route';

function makeRequest(headers: Record<string, string> = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    headers: {
      get: (name: string) => map.get(name.toLowerCase()) ?? null,
    },
  } as unknown as Parameters<typeof GET>[0];
}

describe('GET /api/cron/session-cleanup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireCronAuth.mockImplementation(() => undefined);
    mockDeleteAndCount.mockResolvedValue(0);
  });

  it('rejects unauthorized requests when requireCronAuth throws AuthorizationError', async () => {
    mockRequireCronAuth.mockImplementationOnce(() => {
      throw new AuthorizationError('Acesso não autorizado.');
    });

    const res = await GET(makeRequest(), { params: Promise.resolve({}) });

    expect(res.status).toBe(403);
    expect(mockWhere).not.toHaveBeenCalled();
  });

  it('deletes only sessions with expiresAt < now and returns { deletedCount }', async () => {
    mockDeleteAndCount.mockResolvedValueOnce(4);

    const res = await GET(makeRequest({ authorization: 'Bearer test-secret' }), { params: Promise.resolve({}) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ deletedCount: 4 });
    expect(mockRequireCronAuth).toHaveBeenCalledTimes(1);
    expect(mockWhere).toHaveBeenCalledTimes(1);
    expect(mockDeleteAndCount).toHaveBeenCalledTimes(1);

    const predicate = mockWhere.mock.calls[0]?.[0] as (s: { expiresAt: { lt: jest.Mock } }) => unknown;
    const lt = jest.fn(() => 'lt-expr');
    expect(predicate({ expiresAt: { lt } })).toBe('lt-expr');
    expect(lt).toHaveBeenCalledWith(expect.any(Date));
  });

  it('returns { deletedCount: 0 } when no expired sessions exist', async () => {
    mockDeleteAndCount.mockResolvedValueOnce(0);

    const res = await GET(makeRequest({ authorization: 'Bearer test-secret' }), { params: Promise.resolve({}) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ deletedCount: 0 });
  });
});
