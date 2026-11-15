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

const EXPECTED_HASH = 'expected-storage-hash-abc123';
const mockQuery = jest.fn();
const mockSqlTag = jest.fn(() => ({
  returnsRow: () => ({
    build: () => ({ sql: 'SELECT core_hash FROM prisma_contract.marker' }),
  }),
}));

jest.mock('@/prisma/db', () => ({
  db: {
    contract: {
      storage: { storageHash: EXPECTED_HASH },
    },
    raw: {
      sql: (...args: unknown[]) => (mockSqlTag as (...a: unknown[]) => unknown)(...args),
    },
    runtime: () => ({
      query: (...args: unknown[]) => mockQuery(...args),
    }),
  },
}));

const mockPing = jest.fn();
jest.mock('@/lib/redis', () => ({
  redis: {
    ping: (...args: unknown[]) => mockPing(...args),
  },
}));

jest.mock('@/lib/log', () => ({
  logError: jest.fn(),
  logWarn: jest.fn(),
}));

import { NextRequest } from 'next/server';
import { GET } from './route';

function makeRequest() {
  return {
    method: 'GET',
    url: 'http://localhost:3000/api/health/ready',
    headers: new Headers(),
    nextUrl: new URL('http://localhost:3000/api/health/ready'),
  } as unknown as NextRequest;
}

describe('GET /api/health/ready', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 200 when database, migration marker, and Redis are all healthy', async () => {
    mockQuery.mockResolvedValueOnce([{ core_hash: EXPECTED_HASH }]);
    mockPing.mockResolvedValueOnce('PONG');

    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: { status: string; checks: Record<string, string> };
      headers: Headers;
    };

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(res.body).toEqual({
      status: 'ok',
      checks: {
        database: 'ok',
        migrations: 'ok',
        redis: 'ok',
      },
    });
  });

  it('returns 503 naming database without secrets when database is unreachable', async () => {
    mockQuery.mockRejectedValueOnce(new Error('ECONNREFUSED postgresql://user:super-secret@db:5432/prod'));
    mockPing.mockResolvedValueOnce('PONG');

    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: { status: string; checks: Record<string, string>; failing: string[] };
      headers: Headers;
    };

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(res.body.status).toBe('error');
    expect(res.body.checks.database).toBe('error');
    expect(res.body.checks.redis).toBe('ok');
    expect(res.body.failing).toContain('database');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('postgresql://');
  });

  it('returns 503 naming migrations when marker hash does not match contract', async () => {
    mockQuery.mockResolvedValueOnce([{ core_hash: 'stale-hash-000' }]);
    mockPing.mockResolvedValueOnce('PONG');

    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: { status: string; checks: Record<string, string>; failing: string[] };
    };

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      checks: {
        database: 'ok',
        migrations: 'error',
        redis: 'ok',
      },
      failing: ['migrations'],
    });
  });

  it('returns 503 naming migrations (not database) when marker table is missing (42P01)', async () => {
    const err = Object.assign(new Error('relation "prisma_contract.marker" does not exist'), { code: '42P01' });
    mockQuery.mockRejectedValueOnce(err);
    mockPing.mockResolvedValueOnce('PONG');

    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: { status: string; checks: Record<string, string>; failing: string[] };
    };

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      checks: {
        database: 'ok',
        migrations: 'error',
        redis: 'ok',
      },
      failing: ['migrations'],
    });
  });

  it('returns 503 naming redis without secrets when Redis is unreachable', async () => {
    mockQuery.mockResolvedValueOnce([{ core_hash: EXPECTED_HASH }]);
    mockPing.mockRejectedValueOnce(new Error('ECONNREFUSED redis://:redis-secret@redis:6379'));

    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: { status: string; checks: Record<string, string>; failing: string[] };
    };

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      checks: {
        database: 'ok',
        migrations: 'ok',
        redis: 'error',
      },
      failing: ['redis'],
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('redis-secret');
    expect(serialized).not.toContain('redis://');
  });

  it('returns 503 naming both database and redis when both fail', async () => {
    mockQuery.mockRejectedValueOnce(new Error('connection timeout'));
    mockPing.mockRejectedValueOnce(new Error('connection timeout'));

    const res = (await GET(makeRequest())) as unknown as {
      status: number;
      body: { status: string; checks: Record<string, string>; failing: string[] };
    };

    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe('error');
    expect(res.body.checks.redis).toBe('error');
    expect(res.body.failing).toEqual(expect.arrayContaining(['database', 'redis']));
  });
});
