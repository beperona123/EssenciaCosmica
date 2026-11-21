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

const mockWhere = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: { orm: { public: { FiscalDocument: { where: (...args: unknown[]) => mockWhere(...args) } } } },
}));

const mockReconcile = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: { reconcile: (...args: unknown[]) => mockReconcile(...args) },
}));

import { NextRequest } from 'next/server';
import { GET } from './route';

function makeRequest(secret?: string) {
  const headers = new Headers();
  if (secret) headers.set('authorization', `Bearer ${secret}`);
  return { headers, nextUrl: new URL('http://localhost:3000/api/cron/nfe-reconcile') } as unknown as NextRequest;
}

const staleDoc = (ref: string) => ({
  ref,
  status: 'PROCESSING',
  emissionRequestedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
});

/** `FiscalDocument.where({ status }).all()` answers per status: PENDING first, PROCESSING second. */
function seedDocs(processing: Array<ReturnType<typeof staleDoc>>) {
  mockWhere.mockImplementation((query: { status: string }) => ({
    all: async () => (query.status === 'PROCESSING' ? processing : []),
  }));
}

const body = (res: unknown) => (res as { body: { data: Record<string, number> } }).body.data;

describe('GET /api/cron/nfe-reconcile', () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CRON_SECRET = 'test-cron-secret';
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it('isolates a failing document: two of three reconcile, one failure is counted, and the sweep answers 200', async () => {
    seedDocs([staleDoc('a'), staleDoc('b'), staleDoc('c')]);
    mockReconcile.mockImplementation(async (ref: string) => {
      if (ref === 'b') throw new Error('provider exploded');
      return 'authorized';
    });

    const res = await GET(makeRequest('test-cron-secret'));

    expect(res.status).toBe(200);
    expect(body(res)).toEqual({ checked: 3, reconciled: 2, failed: 1, pending: 0 });
    expect(mockReconcile).toHaveBeenCalledTimes(3);
  });

  it('counts each outcome: rejected reconciles, error fails, pending stays pending, noop is not counted', async () => {
    seedDocs([staleDoc('a'), staleDoc('b'), staleDoc('c'), staleDoc('d')]);
    const outcomes: Record<string, string> = { a: 'rejected', b: 'error', c: 'pending', d: 'noop' };
    mockReconcile.mockImplementation(async (ref: string) => outcomes[ref]);

    const res = await GET(makeRequest('test-cron-secret'));

    expect(res.status).toBe(200);
    expect(body(res)).toEqual({ checked: 4, reconciled: 1, failed: 1, pending: 1 });
  });

  it('skips a document emitted less than two minutes ago', async () => {
    seedDocs([{ ...staleDoc('fresh'), emissionRequestedAt: new Date().toISOString() }]);

    const res = await GET(makeRequest('test-cron-secret'));

    expect(body(res)).toEqual({ checked: 0, reconciled: 0, failed: 0, pending: 0 });
    expect(mockReconcile).not.toHaveBeenCalled();
  });

  it('rejects a request with no valid secret', async () => {
    seedDocs([staleDoc('a')]);

    await expect(GET(makeRequest('wrong'))).resolves.toMatchObject({ status: 401 });
    expect(mockReconcile).not.toHaveBeenCalled();
  });
});
