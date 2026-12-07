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

jest.mock('@/lib/adminGuard', () => ({ requireAdmin: jest.fn().mockResolvedValue({ userId: 'admin-1', role: 'ADMIN' }) }));

let mockOrders: Array<Record<string, unknown>> = [];
let mockFiscalDocsByOrder: Record<string, Array<Record<string, unknown>>> = {};
let mockUsers: Array<Record<string, unknown>> = [];
let mockShipments: Array<Record<string, unknown>> = [];
let mockQuotes: Array<Record<string, unknown>> = [];
let mockItems: Array<Record<string, unknown>> = [];
const mockQueryCounts: Record<string, number> = {};

// Supports both `where({ field: value })` and `where((r) => r.field.in(ids))`.
function mockMatch(model: string, rows: Array<Record<string, unknown>>, arg: unknown) {
  mockQueryCounts[model] = (mockQueryCounts[model] ?? 0) + 1;
  if (typeof arg === 'function') {
    const probe = new Proxy({}, {
      get: (_t, field) => ({ in: (ids: unknown[]) => ({ field: String(field), ids }) }),
    });
    const { field, ids } = (arg as (r: unknown) => { field: string; ids: unknown[] })(probe);
    return rows.filter((r) => ids.includes(r[field]));
  }
  const filters = Object.entries(arg as Record<string, unknown>);
  return rows.filter((r) => filters.every(([k, v]) => r[k] === v));
}

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Order: {
          orderBy: () => ({ all: async () => mockOrders }),
          where: ({ id }: { id: string }) => ({
            first: async () => mockOrders.find((o) => o.id === id) ?? null,
          }),
        },
        FiscalDocument: {
          where: (arg: unknown) => ({
            all: async () =>
              typeof arg === 'function'
                ? mockMatch(
                    'FiscalDocument',
                    Object.entries(mockFiscalDocsByOrder).flatMap(([orderId, docs]) => docs.map((d) => ({ ...d, orderId }))),
                    arg,
                  )
                : mockFiscalDocsByOrder[(arg as { orderId: string }).orderId] ?? [],
          }),
        },
        User: {
          where: ({ id }: { id: string }) => ({
            first: async () => mockUsers.find((u) => u.id === id) ?? null,
          }),
        },
        Shipment: { where: (arg: unknown) => ({ all: async () => mockMatch('Shipment', mockShipments, arg) }) },
        ShippingQuote: { where: (arg: unknown) => ({ all: async () => mockMatch('ShippingQuote', mockQuotes, arg) }) },
        OrderItem: {
          where: (arg: unknown) => {
            const chain = {
              include: () => chain,
              all: async () => mockMatch('OrderItem', mockItems, arg),
            };
            return chain;
          },
        },
      },
    },
  },
}));

jest.mock('@/services/payments/payment-expiry.service', () => ({
  PaymentExpiryService: { reconcileMany: jest.fn(async (orders: unknown[]) => orders.map(() => ({}))) },
}));
jest.mock('@/services/shipping/shipment.service', () => ({
  ShipmentService: { reconcileOpenShipments: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('@/lib/log', () => ({ logError: jest.fn() }));

import { NextRequest } from 'next/server';
import { GET } from './route';

function req(query = '') {
  return {
    url: `http://localhost/api/admin/orders${query ? `?${query}` : ''}`,
    headers: new Headers(),
  } as unknown as NextRequest;
}

describe('GET /api/admin/orders — pendingNfe filter', () => {
  beforeEach(() => {
    mockUsers = [{ id: 'u-1', name: 'Maria Silva' }];
    mockOrders = [
      { id: 'ord-paid-none', userId: 'u-1', status: 'PAYMENT_APPROVED', createdAt: '2026-11-24T10:00:00Z' },
      { id: 'ord-sep-proc', userId: 'u-1', status: 'SEPARATING', createdAt: '2026-11-24T09:00:00Z' },
      { id: 'ord-sep-stuck', userId: 'u-1', status: 'SEPARATING', createdAt: '2026-11-24T08:30:00Z' },
      { id: 'ord-sep-err', userId: 'u-1', status: 'SEPARATING', createdAt: '2026-11-24T08:00:00Z' },
      { id: 'ord-paid-auth-err', userId: 'u-1', status: 'PAYMENT_APPROVED', createdAt: '2026-11-24T07:30:00Z' },
      { id: 'ord-paid-cancelled-nfe', userId: 'u-1', status: 'PAYMENT_APPROVED', createdAt: '2026-11-24T07:00:00Z' },
      { id: 'ord-paid-auth', userId: 'u-1', status: 'PAYMENT_APPROVED', createdAt: '2026-11-24T06:00:00Z' },
      { id: 'ord-unpaid', userId: 'u-1', status: 'AWAITING_PAYMENT', createdAt: '2026-11-24T05:00:00Z' },
      { id: 'ord-cancelled', userId: 'u-1', status: 'CANCELLED', createdAt: '2026-11-24T04:00:00Z' },
      { id: 'ord-shipped', userId: 'u-1', status: 'SHIPPED', createdAt: '2026-11-24T03:00:00Z' },
    ];
    const stuckTime = new Date(Date.now() - 45 * 60_000).toISOString();
    mockFiscalDocsByOrder = {
      'ord-paid-none': [],
      'ord-sep-proc': [
        { id: 'd-proc', status: 'PROCESSING', supersededById: null, emissionRequestedAt: new Date().toISOString(), createdAt: new Date().toISOString() },
      ],
      'ord-sep-stuck': [
        { id: 'd-stuck', status: 'PROCESSING', supersededById: null, emissionRequestedAt: stuckTime, createdAt: stuckTime },
      ],
      'ord-sep-err': [
        { id: 'd-err', status: 'ERROR', supersededById: null, createdAt: '2026-11-24T08:05:00Z' },
      ],
      'ord-paid-auth-err': [
        { id: 'd-auth-err', status: 'AUTHORIZATION_ERROR', supersededById: null, createdAt: '2026-11-24T07:35:00Z' },
      ],
      'ord-paid-cancelled-nfe': [
        { id: 'd-can', status: 'CANCELLED', supersededById: null, createdAt: '2026-11-24T07:05:00Z' },
      ],
      'ord-paid-auth': [
        { id: 'd-old-err', status: 'ERROR', supersededById: 'd-auth', createdAt: '2026-11-24T06:05:00Z' },
        { id: 'd-auth', status: 'AUTHORIZED', supersededById: null, createdAt: '2026-11-24T06:10:00Z' },
      ],
    };
  });

  it('lists only PAYMENT_APPROVED/SEPARATING orders without an AUTHORIZED NF-e and reports their fiscal state', async () => {
    const res = (await GET(req('pendingNfe=1'))) as unknown as {
      status: number;
      body: { data: Array<{ id: string; nfeState?: string }>; total: number };
    };

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(6);
    expect(res.body.data.map((o) => ({ id: o.id, nfeState: o.nfeState }))).toEqual([
      { id: 'ord-paid-none', nfeState: 'NONE' },
      { id: 'ord-sep-proc', nfeState: 'PROCESSING' },
      { id: 'ord-sep-stuck', nfeState: 'ERROR' },
      { id: 'ord-sep-err', nfeState: 'ERROR' },
      { id: 'ord-paid-auth-err', nfeState: 'ERROR' },
      { id: 'ord-paid-cancelled-nfe', nfeState: 'NONE' },
    ]);
  });
});

describe('GET /api/admin/orders: pre-sale dispatch worklist', () => {
  const day = 86_400_000;
  const past = new Date(Date.now() - 3 * day).toISOString();
  const future = new Date(Date.now() + 30 * day).toISOString();
  const authorized = (id: string) => [
    { id: `d-${id}`, status: 'AUTHORIZED', chave: `chave-${id}`, supersededById: null, createdAt: '2026-11-20T10:00:00Z' },
  ];
  const readyParts = (id: string) => {
    mockShipments.push({ id: `sh-${id}`, orderId: id, type: 'ORIGINAL', status: 'DRAFT', packagingConfirmedAt: null });
    mockQuotes.push({ id: `q-${id}`, lockedAt: '2026-11-20T10:00:00Z', isEstimated: false });
    mockFiscalDocsByOrder[id] = authorized(id);
  };
  const order = (id: string, status = 'PAYMENT_APPROVED', extra: Record<string, unknown> = {}) => {
    mockOrders.push({
      id, userId: 'u-1', status, shippingQuoteId: `q-${id}`, manualHandlingRequired: false,
      createdAt: '2026-11-20T10:00:00Z', ...extra,
    });
  };
  const item = (orderId: string, batch: Record<string, unknown> | null, productName = 'Essência Cósmica') => {
    mockItems.push({ id: `i-${orderId}`, orderId, batch, product: { name: productName } });
  };

  beforeEach(() => {
    mockUsers = [{ id: 'u-1', name: 'Maria Silva' }];
    mockOrders = [];
    mockShipments = [];
    mockQuotes = [];
    mockItems = [];
    mockFiscalDocsByOrder = {};
    for (const k of Object.keys(mockQueryCounts)) delete mockQueryCounts[k];

    order('ord-waiting', 'PAYMENT_APPROVED'); // PRE_SALE, future launch
    item('ord-waiting', { status: 'PRE_SALE', launchDate: future });

    order('ord-active-ready', 'SEPARATING'); // launched to ACTIVE, everything in place
    item('ord-active-ready', { status: 'ACTIVE', launchDate: past });
    readyParts('ord-active-ready');

    order('ord-soldout-launched', 'PAYMENT_APPROVED'); // launched to SOLD_OUT, no NF-e
    item('ord-soldout-launched', { status: 'SOLD_OUT', launchDate: past });

    order('ord-soldout-early', 'PAYMENT_APPROVED'); // sold out before its date
    item('ord-soldout-early', { status: 'SOLD_OUT', launchDate: future });
    readyParts('ord-soldout-early');

    order('ord-regular', 'PAYMENT_APPROVED'); // never pre-sale
    item('ord-regular', { status: 'ACTIVE', launchDate: null });
    readyParts('ord-regular');

    for (const [id, status] of [['ord-unpaid', 'AWAITING_PAYMENT'], ['ord-cancelled', 'CANCELLED'], ['ord-shipped', 'SHIPPED']]) {
      order(id, status);
      item(id, { status: 'PRE_SALE', launchDate: future });
    }
  });

  type Row = {
    id: string;
    shipmentId?: string;
    readyToDispatch?: boolean;
    nfeState?: string;
    presale?: { products: string[]; launchDate: string | null; launched: boolean };
  };
  const get = async (query: string) =>
    (await GET(req(query))) as unknown as { status: number; body: { data: Row[]; total: number } };

  it('lists paid unshipped orders with a pre-sale batch, whatever the batch status is now', async () => {
    const res = await get('presale=1');
    expect(res.status).toBe(200);
    expect(res.body.data.map((o) => o.id)).toEqual([
      'ord-waiting', 'ord-active-ready', 'ord-soldout-launched', 'ord-soldout-early',
    ]);
    expect(res.body.total).toBe(4);
  });

  it('reports product, launch date, launched flag and the NF-e state per order', async () => {
    const res = await get('presale=1');
    const byId = Object.fromEntries(res.body.data.map((o) => [o.id, o]));
    expect(byId['ord-waiting'].presale).toEqual({ products: ['Essência Cósmica'], launchDate: future, launched: false });
    expect(byId['ord-waiting'].nfeState).toBe('NONE');
    expect(byId['ord-active-ready'].presale?.launched).toBe(true);
    expect(byId['ord-active-ready'].nfeState).toBe('AUTHORIZED');
    expect(byId['ord-soldout-launched'].presale?.launched).toBe(true);
    expect(byId['ord-soldout-launched'].nfeState).toBe('NONE');
    expect(byId['ord-soldout-early'].presale?.launched).toBe(false);
  });

  it('flags ready only when launched and every dispatch precondition holds', async () => {
    const res = await get('presale=1');
    const ready = Object.fromEntries(res.body.data.map((o) => [o.id, o.readyToDispatch]));
    expect(ready).toEqual({
      'ord-waiting': false,
      'ord-active-ready': true,
      'ord-soldout-launched': false,
      'ord-soldout-early': false, // everything in place but the batch sold out before its date
    });
    expect(res.body.data.find((o) => o.id === 'ord-active-ready')?.shipmentId).toBe('sh-ord-active-ready');
  });

  it('uses the same ready rule in the readyToDispatch filter', async () => {
    const res = await get('readyToDispatch=1');
    expect(res.body.data.map((o) => o.id)).toEqual(['ord-active-ready', 'ord-regular']);
    const presale = await get('presale=1&readyToDispatch=1');
    expect(presale.body.data.map((o) => o.id)).toEqual(['ord-active-ready']);
  });

  it('does not mark an order ready when manual handling is required or the quote is estimated', async () => {
    order('ord-manual', 'PAYMENT_APPROVED', { manualHandlingRequired: true });
    item('ord-manual', { status: 'ACTIVE', launchDate: past });
    readyParts('ord-manual');
    order('ord-estimated', 'PAYMENT_APPROVED');
    item('ord-estimated', { status: 'ACTIVE', launchDate: past });
    readyParts('ord-estimated');
    mockQuotes.find((q) => q.id === 'q-ord-estimated')!.isEstimated = true;

    const res = await get('presale=1');
    const ready = Object.fromEntries(res.body.data.map((o) => [o.id, o.readyToDispatch]));
    expect(ready['ord-manual']).toBe(false);
    expect(ready['ord-estimated']).toBe(false);
  });

  it('paginates and counts after the pre-sale filter', async () => {
    const page2 = await get('presale=1&limit=3&page=2');
    expect(page2.body.total).toBe(4);
    expect(page2.body.data.map((o) => o.id)).toEqual(['ord-soldout-early']);
  });

  it('batches its reads: query count does not grow with the number of orders', async () => {
    await get('presale=1');
    const before = { ...mockQueryCounts };
    for (let i = 0; i < 10; i++) {
      const id = `ord-extra-${i}`;
      order(id);
      item(id, { status: 'PRE_SALE', launchDate: future });
    }
    for (const k of Object.keys(mockQueryCounts)) delete mockQueryCounts[k];
    await get('presale=1');
    expect(mockQueryCounts).toEqual(before);
  });

  describe('query parameter validation', () => {
    it('rejects non-numeric page with 400', async () => {
      const res = await get('page=abc');
      expect(res.status).toBe(400);
    });

    it('rejects oversized limit (>100) with 400', async () => {
      const res = await get('limit=101');
      expect(res.status).toBe(400);
    });

    it('rejects unknown order status with 400', async () => {
      const res = await get('status=NOT_A_REAL_STATUS');
      expect(res.status).toBe(400);
    });

    it('applies default page=1 and limit=20 when omitted', async () => {
      const res = await get('');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ page: 1, limit: 20 });
    });
  });
});
