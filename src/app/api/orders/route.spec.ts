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

const mockCreateOrder = jest.fn();
jest.mock('@/services/orders/order.service', () => ({
  OrderService: {
    getOwnedAddress: jest.fn().mockResolvedValue({ id: 'addr-1' }),
    createOrder: (...args: unknown[]) => mockCreateOrder(...args),
  },
}));

import type { NextRequest } from 'next/server';
import { POST } from './route';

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

const VALID = { addressId: 'addr-1', couponCodes: [], lines: [{ productId: 'p1', quantity: 1 }], shippingServiceId: 1 };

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
