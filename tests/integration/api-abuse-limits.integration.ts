/**
 * `fix-api-abuse-limits` (SEC-A12): the order, quote and Pix routes refuse oversized bodies and inputs
 * and rate-limit per signed-in buyer. Redis is flushed after every test, so each case starts at zero.
 */
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import {
  MAX_COUPON_CODE_LENGTH,
  MAX_COUPON_CODES,
  MAX_ORDER_LINES,
  ORDER_QUOTES_PER_WINDOW,
  ORDER_SUBMITS_PER_WINDOW,
  PIX_REQUESTS_PER_WINDOW,
} from '@/lib/constants/api-limits';
import { POST as orderPOST } from '@/app/api/orders/route';
import { POST as quotePOST } from '@/app/api/orders/quote/route';
import { POST as pixPOST } from '@/app/api/orders/[id]/pix/route';
import { POST as shippingQuotePOST } from '@/app/api/shipping/quote/route';

const PASSWORD = 'Sup3r-S3cret!';

async function buyerWithId(): Promise<{ token: string; userId: string }> {
  const email = `buyer-limits-${crypto.randomUUID()}@test.com`;
  const userId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email,
    name: 'Cliente Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const { accessToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  return { token: accessToken, userId };
}

const buyer = async () => (await buyerWithId()).token;

function post(url: string, token: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const submit = (token: string, body: unknown) => orderPOST(post('http://localhost/api/orders', token, body));
const quote = (token: string, body: unknown) => quotePOST(post('http://localhost/api/orders/quote', token, body));
const pix = (token: string, id: string) =>
  pixPOST(post(`http://localhost/api/orders/${id}/pix`, token, {}), { params: Promise.resolve({ id }) });

const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ productId: `p${i}`, quantity: 1 }));
const checkoutBody = (overrides: Record<string, unknown> = {}) => ({
  addressId: 'addr',
  couponCodes: [],
  lines: lines(1),
  shippingServiceId: 1,
  expectedTotal: 0,
  ...overrides,
});

describe('API abuse limits (DB integration)', () => {
  describe('request body cap', () => {
    it('refuses a 2 MiB order body with 413 and pt-BR copy', async () => {
      const token = await buyer();
      const res = await submit(token, JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) }));
      expect(res.status).toBe(413);
      expect((await res.json()).error).toMatch(/grande demais/i);
    });

    it('refuses an oversized body that declares its size up front', async () => {
      const token = await buyer();
      const req = new NextRequest('http://localhost/api/orders/quote', {
        method: 'POST',
        headers: {
          cookie: `accessToken=${token}`,
          'content-type': 'application/json',
          'content-length': String(2 * 1024 * 1024),
        },
        body: '{}',
      });
      expect((await quotePOST(req)).status).toBe(413);
    });

    it('still lets a normal body through to the route', async () => {
      const token = await buyer();
      const res = await submit(token, checkoutBody({ addressId: '' }));
      expect(res.status).toBe(400); // reaches the schema: "Selecione um endereço de entrega."
    });
  });

  describe('checkout input bounds', () => {
    const shippingQuote = (lineCount: number) =>
      shippingQuotePOST(
        new NextRequest('http://localhost/api/shipping/quote', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cep: '01000-000', lines: lines(lineCount) }),
        }),
      );

    it('refuses 1 000 lines on the shipping quote with 422 and no batch read', async () => {
      const res = await shippingQuote(1_000);
      expect(res.status).toBe(422);
      expect((await res.json()).code).toBe('INPUT_LIMIT_EXCEEDED');
    });

    it('refuses 10 000 lines on the shipping quote: the body is over the size cap', async () => {
      expect((await shippingQuote(10_000)).status).toBe(413);
    });

    it.each([
      ['an order', submit],
      ['an order quote', quote],
    ])('refuses %s with too many lines, too many coupons or a long coupon code (422)', async (_name, send) => {
      const token = await buyer();
      const tooManyLines = await send(token, checkoutBody({ lines: lines(MAX_ORDER_LINES + 1) }));
      const tooManyCoupons = await send(
        token,
        checkoutBody({ couponCodes: Array.from({ length: MAX_COUPON_CODES + 1 }, (_, i) => `C${i}`) }),
      );
      const longCoupon = await send(token, checkoutBody({ couponCodes: ['A'.repeat(MAX_COUPON_CODE_LENGTH + 1)] }));
      expect([tooManyLines.status, tooManyCoupons.status, longCoupon.status]).toEqual([422, 422, 422]);
    });
  });

  describe('rate limits per buyer', () => {
    it('refuses the order submission over the limit with 429 and writes nothing', async () => {
      const { token, userId } = await buyerWithId();
      for (let i = 0; i < ORDER_SUBMITS_PER_WINDOW; i++) {
        expect((await submit(token, checkoutBody({ addressId: '' }))).status).toBe(400);
      }
      const res = await submit(token, checkoutBody());
      expect(res.status).toBe(429);
      expect((await res.json()).error).toMatch(/aguarde/i);
      expect(await db.orm.public.Order.where({ userId }).all()).toHaveLength(0);
    });

    it('refuses the quote over the limit with 429', async () => {
      const token = await buyer();
      for (let i = 0; i < ORDER_QUOTES_PER_WINDOW; i++) {
        expect((await quote(token, checkoutBody({ addressId: '' }))).status).toBe(400);
      }
      expect((await quote(token, checkoutBody())).status).toBe(429);
    });

    it('refuses the Pix request over the limit with 429', async () => {
      const token = await buyer();
      const orderId = crypto.randomUUID();
      for (let i = 0; i < PIX_REQUESTS_PER_WINDOW; i++) {
        expect((await pix(token, orderId)).status).toBe(404);
      }
      expect((await pix(token, orderId)).status).toBe(429);
    });

    it('counts each buyer on their own: one at the limit does not block another', async () => {
      const first = await buyer();
      const second = await buyer();
      for (let i = 0; i < ORDER_SUBMITS_PER_WINDOW; i++) await submit(first, checkoutBody({ addressId: '' }));
      expect((await submit(first, checkoutBody())).status).toBe(429);
      expect((await submit(second, checkoutBody({ addressId: '' }))).status).toBe(400);
    });

    it('serves a normal checkout: a few quotes, then the order request', async () => {
      const token = await buyer();
      for (let i = 0; i < 5; i++) {
        expect((await quote(token, checkoutBody({ addressId: '' }))).status).toBe(400);
      }
      expect((await submit(token, checkoutBody({ addressId: '' }))).status).toBe(400);
    });
  });
});
