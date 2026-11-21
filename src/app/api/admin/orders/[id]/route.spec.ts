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

jest.mock('@/lib/adminGuard', () => ({ requireAdmin: jest.fn() }));

const mockOrder = { id: 'order-1', status: 'PAYMENT_APPROVED', orderItems: [], promotions: [], shipments: [] };
jest.mock('@/prisma/db', () => {
  const chain = (rows: unknown) => {
    const q: Record<string, unknown> = {};
    q.include = () => q;
    q.where = () => q;
    q.first = async () => (Array.isArray(rows) ? (rows[0] ?? null) : rows);
    q.all = async () => (Array.isArray(rows) ? rows : [rows]);
    return q;
  };
  return {
    db: {
      orm: {
        public: {
          Order: { where: () => chain(mockOrder) },
          AdminTask: { where: () => chain([]) },
          OrderStatusHistory: { where: () => chain([]) },
          Shipment: { where: () => chain(null) },
        },
      },
    },
  };
});

jest.mock('@/services/orders/order.service', () => ({ OrderService: {} }));
jest.mock('@/services/payments/payment-expiry.service', () => ({
  PaymentExpiryService: { reconcile: jest.fn().mockResolvedValue({}) },
}));
jest.mock('@/services/shipping/shipment.service', () => ({
  ShipmentService: { reconcileOpenShipments: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('@/services/orders/unlaunchedItem', () => ({ findUnlaunchedItem: jest.fn().mockReturnValue(null) }));

const mockGetActive = jest.fn();
const mockReconcile = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: {
    getActiveDocument: (...args: unknown[]) => mockGetActive(...args),
    reconcile: (...args: unknown[]) => mockReconcile(...args),
  },
}));

const mockLogError = jest.fn();
jest.mock('@/lib/log', () => ({ logError: (...args: unknown[]) => mockLogError(...args) }));

import { NextRequest } from 'next/server';
import { GET } from './route';

const request = { headers: new Headers(), nextUrl: new URL('http://localhost/api/admin/orders/order-1') } as unknown as NextRequest;
const context = { params: Promise.resolve({ id: 'order-1' }) };

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const doc = (overrides: Record<string, unknown> = {}) => ({
  ref: 'order-1',
  status: 'PROCESSING',
  source: 'PROVIDER',
  chave: null,
  xmlUrl: null,
  danfeUrl: null,
  emissionRequestedAt: minutesAgo(5),
  createdAt: minutesAgo(5),
  sefazMessage: null,
  ...overrides,
});

async function fiscalView() {
  const res = (await GET(request, context)) as unknown as { status: number; body: { data: { fiscalDocument: Record<string, unknown> | null } } };
  expect(res.status).toBe(200);
  return res.body.data.fiscalDocument;
}

describe('GET /api/admin/orders/[id] — NF-e view (fix-nfe-emission-failure-recovery)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReconcile.mockResolvedValue('pending');
  });

  it('logs and surfaces a failed lazy reconcile instead of swallowing it', async () => {
    mockGetActive.mockResolvedValue(doc());
    mockReconcile.mockRejectedValue(new Error('database is down'));

    const view = await fiscalView();

    expect(mockLogError).toHaveBeenCalledWith('admin/orders/[id]', expect.stringContaining('order-1'), expect.any(Error));
    expect(view).toMatchObject({ status: 'PROCESSING', reconcileError: expect.stringContaining('consultar') });
  });

  it('has no reconcileError when the lazy reconcile works', async () => {
    mockGetActive.mockResolvedValue(doc());

    expect(await fiscalView()).toMatchObject({ reconcileError: null });
  });

  it('marks an open document past the threshold as stuck, and a recent one as not stuck', async () => {
    mockGetActive.mockResolvedValue(doc({ emissionRequestedAt: minutesAgo(45), createdAt: minutesAgo(45) }));
    expect(await fiscalView()).toMatchObject({ stuck: true });

    mockGetActive.mockResolvedValue(doc());
    expect(await fiscalView()).toMatchObject({ stuck: false });
  });

  it('exposes the provider reason of a failed emission and re-reads the document after reconcile', async () => {
    mockGetActive
      .mockResolvedValueOnce(doc())
      .mockResolvedValueOnce(doc({ status: 'ERROR', sefazMessage: 'Saldo insuficiente.' }));
    mockReconcile.mockResolvedValue('error');

    expect(await fiscalView()).toMatchObject({ status: 'ERROR', failureMessage: 'Saldo insuficiente.', stuck: false });
  });

  it('does not reconcile a document that is already settled', async () => {
    mockGetActive.mockResolvedValue(doc({ status: 'ERROR', sefazMessage: 'x' }));

    await fiscalView();

    expect(mockReconcile).not.toHaveBeenCalled();
  });
});
