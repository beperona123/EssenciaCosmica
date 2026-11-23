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

const mockRateLimitCheck = jest.fn();
jest.mock('@/lib/rateLimiter', () => ({
  RateLimiter: { check: (...args: unknown[]) => mockRateLimitCheck(...args) },
}));

import type { NextRequest } from 'next/server';
import { RateLimitError } from '@/lib/errors';
import { GET } from './route';

function makeReq(ip = '203.0.113.10'): NextRequest {
  return {
    url: 'https://loja.test/api/monitoring/config',
    method: 'GET',
    headers: new Headers({ 'x-forwarded-for': ip }),
  } as unknown as NextRequest;
}

describe('GET /api/monitoring/config', () => {
  const ORIGINAL = { APP_ENV: process.env.APP_ENV, SENTRY_DSN: process.env.SENTRY_DSN };

  beforeEach(() => {
    jest.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue(undefined);
    delete process.env.APP_ENV;
    delete process.env.SENTRY_DSN;
  });

  afterAll(() => {
    process.env.APP_ENV = ORIGINAL.APP_ENV;
    process.env.SENTRY_DSN = ORIGINAL.SENTRY_DSN;
  });

  it.each([
    ['dev', undefined],
    ['dev', 'https://key@example.test/1'],
    ['test', 'https://key@example.test/1'],
    ['staging', undefined],
    ['production', undefined],
  ])('returns disabled config with private no-store for APP_ENV=%s and dsn=%p', async (tier, dsn) => {
    process.env.APP_ENV = tier;
    if (dsn) process.env.SENTRY_DSN = dsn;

    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({
      enabled: false,
      tier: null,
      dsn: null,
      tunnelPath: null,
    });
  });

  it.each(['staging', 'production'] as const)(
    'returns tier, DSN and /monitoring tunnelPath in %s when DSN is configured',
    async (tier) => {
      process.env.APP_ENV = tier;
      process.env.SENTRY_DSN = 'https://key@example.test/1';

      const res = await GET(makeReq());
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await res.json()).toEqual({
        enabled: true,
        tier,
        dsn: 'https://key@example.test/1',
        tunnelPath: '/monitoring',
      });
    },
  );

  it('enforces per-IP rate limiting and answers 429 when exceeded', async () => {
    mockRateLimitCheck.mockRejectedValueOnce(new RateLimitError('Limite excedido.'));
    process.env.APP_ENV = 'production';
    process.env.SENTRY_DSN = 'https://key@example.test/1';

    const res = await GET(makeReq('198.51.100.7'));
    expect(mockRateLimitCheck).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: 'monitoring_config', ip: '198.51.100.7' }),
    );
    expect(res.status).toBe(429);
  });
});
