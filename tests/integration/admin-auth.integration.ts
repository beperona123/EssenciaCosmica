import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { hashPassword } from '@/lib/auth/password';
import { RateLimitError } from '@/lib/errors';
import { GET as dashboardGET } from '@/app/api/admin/dashboard/route';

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
});
