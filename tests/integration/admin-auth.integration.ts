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
import { __setFailNextEmailSend } from './__mocks__/email.service';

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
    headers: accessToken ? { cookie: `accessToken=${accessToken}` } : {},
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
    expect(res.status).toBe(403);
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
    expect(res.status).toBe(403);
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
});
