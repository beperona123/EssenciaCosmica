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
const mockNotifyBuyerIfAuthorized = jest.fn();
const mockStoreFiles = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: {
    reconcile: (...args: unknown[]) => mockReconcile(...args),
    notifyBuyerIfAuthorized: (...args: unknown[]) => mockNotifyBuyerIfAuthorized(...args),
    storeFiles: (...args: unknown[]) => mockStoreFiles(...args),
  },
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

/** `FiscalDocument.where({ status }).all()` answers per status. */
function seedDocs(
  processing: Array<ReturnType<typeof staleDoc>>,
  authorized: Array<Record<string, unknown>> = [],
) {
  mockWhere.mockImplementation((query: { status: string }) => ({
    all: async () => {
      if (query.status === 'PROCESSING') return processing;
      if (query.status === 'AUTHORIZED') return authorized;
      return [];
    },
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

  describe('buyer email retry for unnotified AUTHORIZED documents (fix-nfe-buyer-email-retry)', () => {
    const recentAuthorizedDoc = (overrides: Record<string, unknown> = {}) => ({
      id: 'doc-auth-1',
      orderId: 'order-1',
      ref: 'pedido-order-1',
      status: 'AUTHORIZED',
      supersededById: null,
      buyerNotifiedAt: null,
      retryCount: 1,
      authorizedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      ...overrides,
    });

    it('retries active recent AUTHORIZED documents with buyerNotifiedAt = null', async () => {
      seedDocs([], [
        recentAuthorizedDoc({ id: 'doc-eligible', orderId: 'order-eligible', retryCount: 1 }),
        recentAuthorizedDoc({ id: 'doc-already-sent', orderId: 'order-2', buyerNotifiedAt: new Date().toISOString() }),
        recentAuthorizedDoc({ id: 'doc-superseded', orderId: 'order-3', supersededById: 'doc-newer' }),
        recentAuthorizedDoc({
          id: 'doc-too-old',
          orderId: 'order-4',
          authorizedAt: new Date(Date.now() - 25 * 60 * 60_000).toISOString(),
        }),
        recentAuthorizedDoc({
          id: 'doc-manual-recent-attach-old-dhRecbto',
          orderId: 'order-manual-recent',
          source: 'MANUAL',
          authorizedAt: new Date(Date.now() - 45 * 24 * 60 * 60_000).toISOString(),
          createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        }),
        recentAuthorizedDoc({
          id: 'doc-manual-old-attach',
          orderId: 'order-manual-old',
          source: 'MANUAL',
          authorizedAt: new Date(Date.now() - 45 * 24 * 60 * 60_000).toISOString(),
          createdAt: new Date(Date.now() - 25 * 60 * 60_000).toISOString(),
        }),
        recentAuthorizedDoc({ id: 'doc-max-retries', orderId: 'order-5', retryCount: 5 }),
      ]);
      mockNotifyBuyerIfAuthorized.mockResolvedValue(true);

      const res = await GET(makeRequest('test-cron-secret'));

      expect(res.status).toBe(200);
      expect(mockNotifyBuyerIfAuthorized).toHaveBeenCalledTimes(2);
      expect(mockNotifyBuyerIfAuthorized).toHaveBeenCalledWith('doc-eligible', 'order-eligible');
      expect(mockNotifyBuyerIfAuthorized).toHaveBeenCalledWith(
        'doc-manual-recent-attach-old-dhRecbto',
        'order-manual-recent',
      );
    });

    // fix-nfe-danfe-before-buyer-email: an AUTHORIZED provider NF-e missing a stored file gets it fetched again
    // (without repeating the AdminTask) before the e-mail retry, which then finds both keys.
    it('stores missing files of recent provider NF-e before retrying the e-mail, in that order', async () => {
      const calls: string[] = [];
      seedDocs([], [
        recentAuthorizedDoc({ id: 'doc-no-danfe', orderId: 'order-a', xmlS3Key: 'nfe/a.xml', danfeS3Key: null }),
        recentAuthorizedDoc({ id: 'doc-sent-no-danfe', orderId: 'order-b', buyerNotifiedAt: new Date().toISOString(), danfeS3Key: null, xmlS3Key: 'x' }),
        recentAuthorizedDoc({ id: 'doc-complete', orderId: 'order-c', xmlS3Key: 'x', danfeS3Key: 'y', buyerNotifiedAt: new Date().toISOString() }),
        recentAuthorizedDoc({ id: 'doc-manual', orderId: 'order-d', source: 'MANUAL', xmlS3Key: null, danfeS3Key: null }),
        recentAuthorizedDoc({ id: 'doc-superseded', orderId: 'order-e', supersededById: 'z', danfeS3Key: null }),
      ]);
      mockStoreFiles.mockImplementation(async (ref: string, doc: { id: string }) => {
        calls.push(`store:${doc.id}`);
        return true;
      });
      mockNotifyBuyerIfAuthorized.mockImplementation(async (id: string) => {
        calls.push(`notify:${id}`);
        return true;
      });

      await GET(makeRequest('test-cron-secret'));

      expect(mockStoreFiles).toHaveBeenCalledTimes(2);
      expect(mockStoreFiles).toHaveBeenCalledWith('pedido-order-1', expect.objectContaining({ id: 'doc-no-danfe' }), undefined, { raiseTask: false });
      expect(calls.indexOf('store:doc-no-danfe')).toBeLessThan(calls.indexOf('notify:doc-no-danfe'));
    });

    // Code review: files stored after the 24 h e-mail window must still reach the buyer, who would otherwise never
    // get the NF-e e-mail. The file retry has its own, longer window and e-mails right after completing.
    it('keeps fetching missing files past the e-mail window and e-mails the buyer once they are stored', async () => {
      const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60_000).toISOString();
      seedDocs([], [
        recentAuthorizedDoc({ id: 'doc-3d', orderId: 'order-3d', authorizedAt: daysAgo(3), xmlS3Key: 'x', danfeS3Key: null }),
        recentAuthorizedDoc({ id: 'doc-8d', orderId: 'order-8d', authorizedAt: daysAgo(8), xmlS3Key: 'x', danfeS3Key: null }),
      ]);
      mockStoreFiles.mockResolvedValue(true);
      mockNotifyBuyerIfAuthorized.mockResolvedValue(true);

      await GET(makeRequest('test-cron-secret'));

      expect(mockStoreFiles).toHaveBeenCalledTimes(1);
      expect(mockStoreFiles).toHaveBeenCalledWith('pedido-order-1', expect.objectContaining({ id: 'doc-3d' }), undefined, { raiseTask: false });
      expect(mockNotifyBuyerIfAuthorized).toHaveBeenCalledTimes(1);
      expect(mockNotifyBuyerIfAuthorized).toHaveBeenCalledWith('doc-3d', 'order-3d');
    });

    it('isolates an unexpected error during buyer email retry so remaining documents still retry', async () => {
      seedDocs([], [
        recentAuthorizedDoc({ id: 'doc-a', orderId: 'order-a' }),
        recentAuthorizedDoc({ id: 'doc-b', orderId: 'order-b' }),
      ]);
      mockNotifyBuyerIfAuthorized
        .mockRejectedValueOnce(new Error('unexpected failure'))
        .mockResolvedValueOnce(true);

      const res = await GET(makeRequest('test-cron-secret'));

      expect(res.status).toBe(200);
      expect(mockNotifyBuyerIfAuthorized).toHaveBeenCalledTimes(2);
    });
  });
});
