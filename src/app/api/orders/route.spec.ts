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

jest.mock('@/lib/authGuard', () => ({
  requireAuth: jest.fn().mockResolvedValue({ userId: 'user-1' }),
}));

// The limiter reaches Redis; its own spec and `api-abuse-limits.integration.ts` cover it.
jest.mock('@/services/orders/orderRateLimit', () => ({
  enforceOrderRateLimit: jest.fn().mockResolvedValue(undefined),
}));

// `withIdempotency` reaches Postgres; its own spec and `orders-create.integration.ts` cover it.
jest.mock('@/lib/idempotency', () => ({
  withIdempotency: (_req: unknown, _userId: unknown, _endpoint: unknown, _fp: unknown, handler: () => unknown) => handler(),
}));

const mockCreateOrder = jest.fn();
jest.mock('@/services/orders/order.service', () => ({
  OrderService: {
    getOwnedAddress: jest.fn().mockResolvedValue({ id: 'addr-1' }),
    createOrder: (...args: unknown[]) => mockCreateOrder(...args),
  },
}));

import type { NextRequest } from 'next/server';
import { POST } from './route';
import { PriceChangedError } from '@/lib/errors';

function makeRequest(body: unknown) {
  return {
    method: 'POST',
    json: async () => body,
    headers: new Headers(),
    cookies: { get: () => undefined },
    nextUrl: new URL('http://localhost:3000/api/orders'),
    url: 'http://localhost:3000/api/orders',
  } as unknown as NextRequest;
}

const VALID = { addressId: 'addr-1', couponCodes: [], lines: [{ productId: 'p1', quantity: 1 }], shippingServiceId: 1, expectedTotal: 120 };

describe('POST /api/orders — validation copy (checkout-quote-and-address-guards B-03)', () => {
  beforeEach(() => mockCreateOrder.mockReset());

  it('a missing shipping service is refused in pt-BR, never with Zod\'s English default', async () => {
    const { shippingServiceId: _omit, ...withoutService } = VALID;
    const res = (await POST(makeRequest(withoutService), { params: Promise.resolve({}) })) as unknown as {
      status: number;
      body: { error: string };
    };

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Escolha uma opção de frete antes de pagar.');
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it.each([
    ['no address', { ...VALID, addressId: '' }],
    ['no lines', { ...VALID, lines: [] }],
    ['a bad quantity', { ...VALID, lines: [{ productId: 'p1', quantity: 0 }] }],
  ])('%s is refused with pt-BR copy', async (_label, body) => {
    const res = (await POST(makeRequest(body), { params: Promise.resolve({}) })) as unknown as {
      status: number;
      body: { error: string };
    };
    expect(res.status).toBe(400);
    expect(res.body.error).not.toMatch(/Invalid|expected|received/i);
  });
});

describe('POST /api/orders — the confirmed total (fix-cart-reprices-after-batch-launch)', () => {
  beforeEach(() => mockCreateOrder.mockReset());

  it.each([
    ['missing', undefined],
    ['not a number', '120'],
    ['negative', -1],
  ])('an expectedTotal that is %s is refused in pt-BR and nothing is created', async (_label, expectedTotal) => {
    const res = (await POST(makeRequest({ ...VALID, expectedTotal }), { params: Promise.resolve({}) })) as unknown as {
      status: number;
      body: { error: string };
    };

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Confira o total do pedido antes de pagar.');
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it('passes the confirmed total to the service', async () => {
    mockCreateOrder.mockResolvedValue({ id: 'order-1' });

    const res = (await POST(makeRequest(VALID), { params: Promise.resolve({}) })) as unknown as { status: number };

    expect(res.status).toBe(201);
    expect(mockCreateOrder).toHaveBeenCalledWith('user-1', expect.objectContaining({ expectedTotal: 120 }), undefined);
  });

  it('answers 409 PRICE_CHANGED with the refreshed quote when the service refuses a stale total', async () => {
    mockCreateOrder.mockRejectedValue(new PriceChangedError({ total: 130 }));

    const res = (await POST(makeRequest(VALID), { params: Promise.resolve({}) })) as unknown as {
      status: number;
      body: { error: string; code: string; details?: { quote?: { total: number } } };
    };

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PRICE_CHANGED');
    expect(res.body.error).toBe('O preço mudou. Confira o novo total antes de pagar.');
    expect(res.body.details?.quote?.total).toBe(130);
  });
});
