/** @jest-environment node */
import crypto from 'crypto';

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

const mockShipmentFirst = jest.fn();
const mockShipmentUpdate = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Shipment: { where: () => ({ first: mockShipmentFirst, update: mockShipmentUpdate }) },
      },
    },
  },
}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/adminGuard', () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

import type { NextRequest } from 'next/server';
import { AuthorizationError } from '@/lib/errors';
import { POST } from './route';

const SECRET = 'sf-webhook-secret-for-tests';
const APP_URL = 'https://staging.example.test';
const SHIPMENT_ID = '0b9a4c7e-3f1d-4c2a-9a55-5d1f2b8e6a10';
const context = { params: Promise.resolve({ id: SHIPMENT_ID }) };
const request = { headers: new Headers(), cookies: { get: () => undefined } } as unknown as NextRequest;

const labelled = {
  id: SHIPMENT_ID,
  orderId: 'order-1',
  provider: 'superfrete',
  status: 'LABEL_PURCHASED',
  superfreteOrderId: 'sf-order-1',
  trackingCode: 'SF123BR',
  trackingUrl: null,
  packagingConfirmedAt: '2026-11-26T12:00:00.000Z',
  createdAt: '2026-11-26T11:00:00.000Z',
};

interface Posted {
  url: string;
  body: string;
  signature: string | null;
}

let posted: Posted[];
const fetchMock = jest.fn();

/** The part of a fetch `Response` the service reads. */
function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
}

function bodyOf(res: unknown): { data?: Record<string, unknown>; error?: unknown } {
  return (res as { body: { data?: Record<string, unknown> } }).body;
}

beforeEach(() => {
  jest.clearAllMocks();
  posted = [];
  process.env.APP_ENV = 'staging';
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
  process.env.SUPERFRETE_WEBHOOK_SECRET = SECRET;
  mockRequireAdmin.mockResolvedValue({ userId: 'admin-1', role: 'admin' });
  mockShipmentFirst.mockResolvedValue({ ...labelled });
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    posted.push({ url, body: String(init.body), signature: headers.get('x-me-signature') });
    return reply(200, { ok: true });
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('POST /api/admin/shipments/[id]/simulate-tracking', () => {
  it('is refused in production before any read or webhook call', async () => {
    process.env.APP_ENV = 'production';
    const res = await POST(request, context);
    expect(res.status).toBe(403);
    expect(mockShipmentFirst).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is admin only', async () => {
    mockRequireAdmin.mockRejectedValueOnce(new AuthorizationError('Acesso restrito.'));
    const res = await POST(request, context);
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a shipment id', async () => {
    const res = await POST(request, { params: Promise.resolve({ id: 'not-a-uuid' }) });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an unknown shipment', async () => {
    mockShipmentFirst.mockResolvedValueOnce(null);
    const res = await POST(request, context);
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['without a SuperFrete label', { superfreteOrderId: null }],
    ['of another provider', { provider: 'manual' }],
    ['cancelled', { status: 'CANCELLED' }],
    ['expired', { status: 'EXPIRED' }],
  ])('refuses a shipment %s', async (_label, patch) => {
    mockShipmentFirst.mockResolvedValueOnce({ ...labelled, ...patch });
    const res = await POST(request, context);
    expect(res.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts signed posted and delivered events to the app own webhook and writes nothing itself', async () => {
    const res = await POST(request, context);

    expect(res.status).toBe(202);
    expect(posted.map((p) => p.url)).toEqual([`${APP_URL}/api/webhooks/superfrete`, `${APP_URL}/api/webhooks/superfrete`]);
    const events = posted.map((p) => JSON.parse(p.body) as { event: string; data: Record<string, unknown> });
    expect(events.map((e) => e.event)).toEqual(['order.posted', 'order.delivered']);
    for (const [i, p] of posted.entries()) {
      expect(p.signature).toBe(crypto.createHmac('sha256', SECRET).update(p.body).digest('hex'));
      expect(events[i]!.data).toEqual(
        expect.objectContaining({
          id: 'sf-order-1',
          tracking: 'SF123BR',
          tags: { 0: { name: 'order_id', value: 'order-1' } },
        }),
      );
    }
    expect(mockShipmentUpdate).not.toHaveBeenCalled();
    expect(bodyOf(res).data).toEqual(
      expect.objectContaining({ shipmentId: SHIPMENT_ID, alreadyDelivered: false, events: ['order.posted', 'order.delivered'] }),
    );
  });

  it('fails with the webhook status when the app refuses an event, and stops there', async () => {
    fetchMock.mockImplementationOnce(async (url: string, init: RequestInit) => {
      posted.push({ url, body: String(init.body), signature: null });
      return reply(401, { error: 'x' });
    });
    const res = await POST(request, context);
    expect(res.status).toBe(502);
    expect(posted).toHaveLength(1);
  });

  it('fails when the webhook acknowledges the event without finding the shipment', async () => {
    fetchMock.mockImplementationOnce(async (url: string, init: RequestInit) => {
      posted.push({ url, body: String(init.body), signature: null });
      return reply(200, { ignored: true });
    });
    const res = await POST(request, context);
    expect(res.status).toBe(502);
    expect(posted).toHaveLength(1);
  });

  it('turns a truncated webhook body into a typed 502, not a raw SyntaxError', async () => {
    fetchMock.mockImplementationOnce(async (url: string, init: RequestInit) => {
      posted.push({ url, body: String(init.body), signature: null });
      return { ok: false, status: 502, text: async () => '{"error":' };
    });
    const res = await POST(request, context);
    expect(res.status).toBe(502);
    expect(posted).toHaveLength(1);
  });

  it('is idempotent: a repeated call sends byte-identical events, so the webhook dedupes them', async () => {
    await POST(request, context);
    await POST(request, context);
    expect(posted).toHaveLength(4);
    expect(posted[2]!.body).toBe(posted[0]!.body);
    expect(posted[3]!.body).toBe(posted[1]!.body);
  });

  it('does nothing for a shipment already delivered', async () => {
    mockShipmentFirst.mockResolvedValueOnce({ ...labelled, status: 'DELIVERED' });
    const res = await POST(request, context);
    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(bodyOf(res).data).toEqual(expect.objectContaining({ alreadyDelivered: true, events: [] }));
  });
});
