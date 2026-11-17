import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { hashPassword } from '@/lib/auth/password';
import { RateLimitError } from '@/lib/errors';
import { GET as dashboardGET } from '@/app/api/admin/dashboard/route';
import { POST as requestOtpPOST } from '@/app/api/admin/auth/request-otp/route';
import { POST as verifyOtpPOST } from '@/app/api/admin/auth/verify-otp/route';
import { POST as adminRefreshPOST } from '@/app/api/admin/auth/refresh/route';
import { POST as adminLogoutPOST } from '@/app/api/admin/auth/logout/route';
import { __setFailNextEmailSend } from './__mocks__/email.service';
import { __mockCookieStore } from './__mocks__/next-headers';

const ADMIN_EMAIL = 'admin-mfa@test.com';
const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function seedAdmin(email = ADMIN_EMAIL) {
  return db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'MFA Admin',
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
}

function dashboardRequest(accessToken?: string) {
  return new NextRequest('http://localhost/api/admin/dashboard', {
    headers: accessToken ? { cookie: `adminAccessToken=${accessToken}` } : {},
  });
}

const DISALLOWED_IP = '203.0.113.9';

function requestOtpRequest(body: unknown, ip: string) {
  return new NextRequest('http://localhost/api/admin/auth/request-otp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

function verifyOtpRequest(body: unknown, ip: string) {
  return new NextRequest('http://localhost/api/admin/auth/verify-otp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

function adminRefreshRequest(ip = '127.0.0.1') {
  return new NextRequest('http://localhost/api/admin/auth/refresh', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
  });
}

function adminLogoutRequest(ip = '127.0.0.1') {
  return new NextRequest('http://localhost/api/admin/auth/logout', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
  });
}

describe('Admin Auth MFA Integration (DB + Redis)', () => {
  it('runs the full admin login -> MFA -> authorized dashboard call', async () => {
    await seedAdmin();

    // Step 1: password check issues an emailed code stored under the admin prefix.
    await AuthService.requestAdminMFA(ADMIN_EMAIL, ADMIN_PASSWORD, '127.0.0.1');

    const emailHash = AuthService.hashValue(ADMIN_EMAIL);
    const storedHash = await redis.get(`otp:admin_mfa:${emailHash}`);
    expect(storedHash).toBe(AuthService.hashValue(MFA_CODE));

    // Step 2: re-check password + code, mint tokens via the shared login path.
    const { accessToken, refreshToken } = await AuthService.verifyAdminMFA(
      ADMIN_EMAIL,
      ADMIN_PASSWORD,
      MFA_CODE,
      '127.0.0.1',
    );
    expect(accessToken).toBeDefined();
    expect(refreshToken).toBeDefined();

    // Code is single-use.
    expect(await redis.get(`otp:admin_mfa:${emailHash}`)).toBeNull();

    // A session row backs the refresh token.
    const session = await db.orm.public.Session
      .where({ refreshTokenHash: AuthService.hashValue(refreshToken) })
      .first();
    expect(session).not.toBeNull();

    // Step 3: the minted access token authorizes an admin route.
    const res = await dashboardGET(dashboardRequest(accessToken));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('actionRequired');
  });

  it('rejects the dashboard route when no admin token is present', async () => {
    const res = await dashboardGET(dashboardRequest());
    expect(res.status).toBe(401);
  });

  it('rejects the dashboard route for a non-admin token', async () => {
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: 'customer-mfa@test.com',
      name: 'Customer',
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });
    const { accessToken } = await AuthService.login('customer-mfa@test.com', ADMIN_PASSWORD, '127.0.0.1');

    const res = await dashboardGET(dashboardRequest(accessToken));
    expect(res.status).toBe(401);
  });

  it('returns 429 (RateLimitError) after repeated MFA verification failures for one email', async () => {
    await seedAdmin();
    await AuthService.requestAdminMFA(ADMIN_EMAIL, ADMIN_PASSWORD, '127.0.0.1');

    // identifierLimit is 4 -> the 5th attempt in the window is throttled.
    for (let attempt = 1; attempt <= 4; attempt++) {
      await expect(
        AuthService.verifyAdminMFA(ADMIN_EMAIL, ADMIN_PASSWORD, '000000', '127.0.0.1'),
      ).rejects.toThrow(); // wrong code -> AuthenticationError
    }

    await expect(
      AuthService.verifyAdminMFA(ADMIN_EMAIL, ADMIN_PASSWORD, '000000', '127.0.0.1'),
    ).rejects.toThrow(RateLimitError);
  });

  describe('admin IP allowlist on the OTP routes', () => {
    it('POST request-otp rejects a disallowed IP before touching credentials/OTP state', async () => {
      const email = 'admin-ip-request@test.com';
      await seedAdmin(email);

      const res = await requestOtpPOST(
        requestOtpRequest({ email, password: ADMIN_PASSWORD }, DISALLOWED_IP),
      );
      expect(res.status).toBe(403);

      const emailHash = AuthService.hashValue(email);
      expect(await redis.get(`otp:admin_mfa:${emailHash}`)).toBeNull();
    });

    it('POST verify-otp rejects a disallowed IP even with correct admin credentials/code', async () => {
      const email = 'admin-ip-verify@test.com';
      await seedAdmin(email);
      await AuthService.requestAdminMFA(email, ADMIN_PASSWORD, '127.0.0.1');

      const res = await verifyOtpPOST(
        verifyOtpRequest({ email, password: ADMIN_PASSWORD, code: MFA_CODE }, DISALLOWED_IP),
      );
      expect(res.status).toBe(403);

      // The code was never consumed — the IP check ran before any credential/OTP check.
      const emailHash = AuthService.hashValue(email);
      expect(await redis.get(`otp:admin_mfa:${emailHash}`)).toBe(AuthService.hashValue(MFA_CODE));
    });

    it('both routes still work end-to-end from an allowed IP', async () => {
      const email = 'admin-ip-allowed@test.com';
      await seedAdmin(email);

      const requestRes = await requestOtpPOST(
        requestOtpRequest({ email, password: ADMIN_PASSWORD }, '127.0.0.1'),
      );
      expect(requestRes.status).toBe(200);

      const verifyRes = await verifyOtpPOST(
        verifyOtpRequest({ email, password: ADMIN_PASSWORD, code: MFA_CODE }, '127.0.0.1'),
      );
      expect(verifyRes.status).toBe(200);
    });
  });

  describe('OTP delivery failure', () => {
    it('POST request-otp returns a typed external-service failure (not a generic 500) and leaves no OTP usable', async () => {
      const email = 'admin-email-fail@test.com';
      await seedAdmin(email);
      __setFailNextEmailSend(true);

      const res = await requestOtpPOST(
        requestOtpRequest({ email, password: ADMIN_PASSWORD }, '127.0.0.1'),
      );
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.code).toBe('EXTERNAL_SERVICE_ERROR');

      const emailHash = AuthService.hashValue(email);
      expect(await redis.get(`otp:admin_mfa:${emailHash}`)).toBeNull();
    });
  });

  describe('Admin realm cookies and endpoints', () => {
    beforeEach(() => {
      __mockCookieStore.clear();
    });

    it('verify-otp sets only adminAccessToken and adminRefreshToken with SameSite=Strict', async () => {
      const email = 'admin-strict-cookies@test.com';
      await seedAdmin(email);
      await AuthService.requestAdminMFA(email, ADMIN_PASSWORD, '127.0.0.1');

      const res = await verifyOtpPOST(
        verifyOtpRequest({ email, password: ADMIN_PASSWORD, code: MFA_CODE }, '127.0.0.1'),
      );
      expect(res.status).toBe(200);

      const adminAccess = res.cookies.get('adminAccessToken');
      const adminRefresh = res.cookies.get('adminRefreshToken');
      expect(adminAccess).toBeDefined();
      expect(adminRefresh).toBeDefined();
      expect(String(adminAccess?.sameSite).toLowerCase()).toBe('strict');
      expect(String(adminRefresh?.sameSite).toLowerCase()).toBe('strict');
      expect(adminAccess?.httpOnly).toBe(true);
      expect(adminRefresh?.httpOnly).toBe(true);

      expect(res.cookies.get('accessToken')).toBeUndefined();
      expect(res.cookies.get('refreshToken')).toBeUndefined();
    });

    it('POST /api/admin/auth/refresh rotates admin session and refuses storefront refreshToken', async () => {
      const email = 'admin-refresh-test@test.com';
      await seedAdmin(email);
      await AuthService.requestAdminMFA(email, ADMIN_PASSWORD, '127.0.0.1');
      const { refreshToken: adminRefresh } = await AuthService.verifyAdminMFA(
        email,
        ADMIN_PASSWORD,
        MFA_CODE,
        '127.0.0.1',
      );

      // Customer session
      await db.orm.public.User.create({
        id: crypto.randomUUID(),
        email: 'customer-refresh@test.com',
        name: 'Customer',
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        role: 'CUSTOMER',
        updatedAt: new Date(),
      });
      const { refreshToken: customerRefresh } = await AuthService.login(
        'customer-refresh@test.com',
        ADMIN_PASSWORD,
        '127.0.0.1',
      );

      // Disallowed IP on refresh route
      __mockCookieStore.set('adminRefreshToken', adminRefresh);
      const ipRes = await adminRefreshPOST(adminRefreshRequest(DISALLOWED_IP));
      expect(ipRes.status).toBe(403);

      // Refuse customer refreshToken
      __mockCookieStore.set('adminRefreshToken', customerRefresh);
      const custRes = await adminRefreshPOST(adminRefreshRequest('127.0.0.1'));
      expect(custRes.status).toBe(403);
      expect(__mockCookieStore.get('adminRefreshToken')).toBeUndefined();

      // Rotate valid admin refreshToken
      __mockCookieStore.set('adminRefreshToken', adminRefresh);
      const okRes = await adminRefreshPOST(adminRefreshRequest('127.0.0.1'));
      expect(okRes.status).toBe(200);
      expect(__mockCookieStore.get('adminAccessToken')).toBeDefined();
      expect(__mockCookieStore.get('adminRefreshToken')).toBeDefined();
      expect(__mockCookieStore.get('adminRefreshToken')?.value).not.toBe(adminRefresh);
    });

    it('POST /api/admin/auth/logout clears only admin cookies and preserves storefront session', async () => {
      const email = 'admin-logout-test@test.com';
      await seedAdmin(email);
      await AuthService.requestAdminMFA(email, ADMIN_PASSWORD, '127.0.0.1');
      const { accessToken: adminAccess, refreshToken: adminRefresh } = await AuthService.verifyAdminMFA(
        email,
        ADMIN_PASSWORD,
        MFA_CODE,
        '127.0.0.1',
      );

      // Storefront session in same test
      await db.orm.public.User.create({
        id: crypto.randomUUID(),
        email: 'customer-logout@test.com',
        name: 'Customer',
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        role: 'CUSTOMER',
        updatedAt: new Date(),
      });
      const { accessToken: customerAccess, refreshToken: customerRefresh } = await AuthService.login(
        'customer-logout@test.com',
        ADMIN_PASSWORD,
        '127.0.0.1',
      );

      __mockCookieStore.set('adminAccessToken', adminAccess);
      __mockCookieStore.set('adminRefreshToken', adminRefresh);
      __mockCookieStore.set('accessToken', customerAccess);
      __mockCookieStore.set('refreshToken', customerRefresh);

      // Disallowed IP on logout route
      const ipRes = await adminLogoutPOST(adminLogoutRequest(DISALLOWED_IP));
      expect(ipRes.status).toBe(403);

      // Allowed IP logout
      const okRes = await adminLogoutPOST(adminLogoutRequest('127.0.0.1'));
      expect(okRes.status).toBe(200);

      // Admin cookies cleared
      expect(__mockCookieStore.get('adminAccessToken')).toBeUndefined();
      expect(__mockCookieStore.get('adminRefreshToken')).toBeUndefined();

      // Storefront cookies left alone
      expect(__mockCookieStore.get('accessToken')?.value).toBe(customerAccess);
      expect(__mockCookieStore.get('refreshToken')?.value).toBe(customerRefresh);

      // Storefront session still refreshes
      const refreshedCust = await AuthService.refreshSession(customerRefresh, 'storefront');
      expect(refreshedCust.accessToken).toBeDefined();

      // Admin session was revoked
      await expect(AuthService.refreshSession(adminRefresh, 'admin')).rejects.toThrow();
    });
  });
});
