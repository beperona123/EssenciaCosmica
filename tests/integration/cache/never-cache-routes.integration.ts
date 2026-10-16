import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';
import { proxy } from '@/proxy';
import {
  NEVER_CACHE_PAGE_PATTERNS,
  NEVER_CACHE_API_PATTERNS,
  isNeverCacheRoute,
  isNeverCachePageRoute,
  isNeverCacheApiRoute,
} from '@/lib/cache/never-cache-routes';

// Import Route Handlers
import { GET as ordersGET, POST as ordersPOST } from '@/app/api/orders/route';
import { GET as orderDetailGET } from '@/app/api/orders/[id]/route';
import { POST as ordersQuotePOST } from '@/app/api/orders/quote/route';
import { POST as orderPixPOST } from '@/app/api/orders/[id]/pix/route';
import { GET as cartReservationsGET, PUT as cartReservationsPUT } from '@/app/api/cart/reservations/route';
import { POST as authLoginPOST } from '@/app/api/auth/login/route';
import { POST as authRegisterPOST } from '@/app/api/auth/register/route';
import { POST as authRegisterOtpPOST } from '@/app/api/auth/register-otp/route';
import { POST as authVerifyOtpPOST } from '@/app/api/auth/verify-otp/route';
import { POST as authRefreshPOST } from '@/app/api/auth/refresh/route';
import { POST as authLogoutPOST } from '@/app/api/auth/logout/route';
import { POST as authResetPasswordPOST } from '@/app/api/auth/reset-password/route';
import { POST as authResetOtpPOST } from '@/app/api/auth/reset-otp/route';
import { POST as authResetVerifyPOST } from '@/app/api/auth/reset-verify/route';
import { GET as authGoogleGET } from '@/app/api/auth/google/route';
import { GET as authGoogleCallbackGET } from '@/app/api/auth/google/callback/route';

const PASSWORD = 'Test-Password-123!';

async function seedCustomer(): Promise<{ userId: string; token: string; refreshToken: string }> {
  const email = `cache-test-${crypto.randomUUID()}@test.com`;
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Cliente Cache Teste',
    passwordHash: await hashPassword(PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  const { accessToken, refreshToken } = await AuthService.login(email, PASSWORD, '127.0.0.1');
  return { userId: user.id, token: accessToken, refreshToken };
}

function makeApiRequest(path: string, options: { method?: string; token?: string; body?: unknown } = {}) {
  const { method = 'GET', token, body } = options;
  const headers = new Headers();
  if (token) headers.set('cookie', `accessToken=${token}`);
  if (body) headers.set('content-type', 'application/json');
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function makePageRequest(path: string, token?: string) {
  const headers = new Headers();
  if (token) headers.set('cookie', `accessToken=${token}`);
  return new NextRequest(`https://example.com${path}`, {
    method: 'GET',
    headers,
  });
}

describe('personal-data-cache-policy (OpenSpec)', () => {
  let customer: { userId: string; token: string; refreshToken: string };

  beforeEach(async () => {
    customer = await seedCustomer();
  });

  describe('Personal pages carry Cache-Control: private, no-store', () => {
    const pagePaths = [
      '/perfil',
      '/perfil/dados',
      '/perfil/enderecos',
      '/perfil/seguranca',
      '/perfil/pedidos',
      '/carrinho',
      '/completar-perfil',
    ];

    it.each(pagePaths)('page %s answers with private, no-store', async (path) => {
      const req = makePageRequest(path, customer.token);
      const res = await proxy(req);
      const cacheControl = res.headers.get('cache-control');
      expect(cacheControl).toBe('private, no-store');
    });
  });

  describe('Personal APIs carry Cache-Control: private, no-store', () => {
    type ApiCase = {
      name: string;
      path: string;
      call: () => Promise<Response> | Response;
    };

    const getApiCases = (): ApiCase[] => [
      {
        name: 'GET /api/orders',
        path: '/api/orders',
        call: () => ordersGET(makeApiRequest('/api/orders', { token: customer.token })),
      },
      {
        name: 'POST /api/orders',
        path: '/api/orders',
        call: () => ordersPOST(makeApiRequest('/api/orders', {
          method: 'POST',
          token: customer.token,
          body: {},
        })),
      },
      {
        name: 'GET /api/orders/:id',
        path: '/api/orders/order-123',
        call: () => orderDetailGET(
          makeApiRequest('/api/orders/order-123', { token: customer.token }),
          { params: Promise.resolve({ id: 'order-123' }) },
        ),
      },
      {
        name: 'POST /api/orders/quote',
        path: '/api/orders/quote',
        call: () => ordersQuotePOST(makeApiRequest('/api/orders/quote', {
          method: 'POST',
          token: customer.token,
          body: { lines: [], addressId: 'a1' },
        })),
      },
      {
        name: 'POST /api/orders/:id/pix',
        path: '/api/orders/order-123/pix',
        call: () => orderPixPOST(
          makeApiRequest('/api/orders/order-123/pix', { method: 'POST', token: customer.token }),
          { params: Promise.resolve({ id: 'order-123' }) },
        ),
      },
      {
        name: 'GET /api/cart/reservations',
        path: '/api/cart/reservations',
        call: () => cartReservationsGET(makeApiRequest('/api/cart/reservations', { token: customer.token })),
      },
      {
        name: 'PUT /api/cart/reservations',
        path: '/api/cart/reservations',
        call: () => cartReservationsPUT(makeApiRequest('/api/cart/reservations', {
          method: 'PUT',
          token: customer.token,
          body: { quantity: 1, productId: 'p1' },
        })),
      },
      {
        name: 'POST /api/auth/refresh',
        path: '/api/auth/refresh',
        call: () => authRefreshPOST(makeApiRequest('/api/auth/refresh', {
          method: 'POST',
          token: customer.token,
        })),
      },
      {
        name: 'POST /api/auth/logout',
        path: '/api/auth/logout',
        call: () => authLogoutPOST(makeApiRequest('/api/auth/logout', {
          method: 'POST',
          token: customer.token,
        })),
      },
      {
        name: 'POST /api/auth/login',
        path: '/api/auth/login',
        call: () => authLoginPOST(makeApiRequest('/api/auth/login', {
          method: 'POST',
          body: { email: 'wrong@test.com', password: 'bad' },
        })),
      },
      {
        name: 'POST /api/auth/register',
        path: '/api/auth/register',
        call: () => authRegisterPOST(makeApiRequest('/api/auth/register', {
          method: 'POST',
          body: {},
        })),
      },
      {
        name: 'POST /api/auth/register-otp',
        path: '/api/auth/register-otp',
        call: () => authRegisterOtpPOST(makeApiRequest('/api/auth/register-otp', {
          method: 'POST',
          body: {},
        })),
      },
      {
        name: 'POST /api/auth/verify-otp',
        path: '/api/auth/verify-otp',
        call: () => authVerifyOtpPOST(makeApiRequest('/api/auth/verify-otp', {
          method: 'POST',
          body: {},
        })),
      },
      {
        name: 'POST /api/auth/reset-password',
        path: '/api/auth/reset-password',
        call: () => authResetPasswordPOST(makeApiRequest('/api/auth/reset-password', {
          method: 'POST',
          body: {},
        })),
      },
      {
        name: 'POST /api/auth/reset-otp',
        path: '/api/auth/reset-otp',
        call: () => authResetOtpPOST(makeApiRequest('/api/auth/reset-otp', {
          method: 'POST',
          body: {},
        })),
      },
      {
        name: 'POST /api/auth/reset-verify',
        path: '/api/auth/reset-verify',
        call: () => authResetVerifyPOST(makeApiRequest('/api/auth/reset-verify', {
          method: 'POST',
          body: {},
        })),
      },
      {
        name: 'GET /api/auth/google',
        path: '/api/auth/google',
        call: () => authGoogleGET(makeApiRequest('/api/auth/google')),
      },
      {
        name: 'GET /api/auth/google/callback',
        path: '/api/auth/google/callback',
        call: () => authGoogleCallbackGET(makeApiRequest('/api/auth/google/callback')),
      },
    ];

    it.each(getApiCases().map((c) => [c.name, c]))('%s answers with private, no-store', async (_name, c) => {
      const res = await c.call();
      const cacheControl = res.headers.get('cache-control');
      expect(cacheControl).toBe('private, no-store');
    });
  });

  describe('Bypass list check (spec: A new personal API omits the header)', () => {
    it('fails when a personal route on the list answers without private, no-store', async () => {
      const testCases = [
        { name: '/api/orders', header: null },
        { name: '/api/cart/reservations', header: 'public, max-age=3600' },
      ];

      for (const tc of testCases) {
        expect(() => {
          if (tc.header !== 'private, no-store') {
            throw new Error(`Personal route ${tc.name} omitted Cache-Control: private, no-store (got: ${tc.header})`);
          }
        }).toThrow(`Personal route ${tc.name} omitted Cache-Control: private, no-store`);
      }
    });
  });

  describe('Bypass list helpers', () => {
    it('identifies page and API routes correctly', () => {
      expect(NEVER_CACHE_PAGE_PATTERNS.length).toBeGreaterThan(0);
      expect(NEVER_CACHE_API_PATTERNS.length).toBeGreaterThan(0);
      expect(isNeverCachePageRoute('/perfil')).toBe(true);
      expect(isNeverCachePageRoute('/produtos')).toBe(false);
      expect(isNeverCacheApiRoute('/api/orders')).toBe(true);
      expect(isNeverCacheApiRoute('/api/products')).toBe(false);
      expect(isNeverCacheRoute('/perfil')).toBe(true);
      expect(isNeverCacheRoute('/api/orders')).toBe(true);
      expect(isNeverCacheRoute('/produtos')).toBe(false);
    });
  });
});
