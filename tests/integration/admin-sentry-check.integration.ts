import crypto from 'crypto';
import { jest } from '@jest/globals';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { AuthService } from '@/services/auth.service';

const captureException = jest.fn(() => 'evt-ex');
const captureMessage = jest.fn(() => 'evt-msg');
const getClient = jest.fn(() => undefined);

jest.unstable_mockModule('@sentry/nextjs', () => ({
  captureException,
  captureMessage,
  getClient,
}));

const { GET } = await import('@/app/api/admin/monitoring/sentry-check/route');

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-sentry-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Sentry Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

describe('GET /api/admin/monitoring/sentry-check (integration)', () => {
  beforeEach(() => {
    captureException.mockClear();
    captureMessage.mockClear();
    getClient.mockReturnValue(undefined);
  });

  it('rejects unauthenticated requests with 401 and sends nothing to Sentry', async () => {
    const res = await GET(
      new NextRequest('http://localhost/api/admin/monitoring/sentry-check?kind=exception'),
    );

    expect(res.status).toBe(401);
    expect(captureException).not.toHaveBeenCalled();
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('allows authenticated admin for kind=exception and kind=message and rejects invalid kind', async () => {
    const token = await adminToken();

    const resEx = await GET(
      new NextRequest('http://localhost/api/admin/monitoring/sentry-check?kind=exception', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    expect(resEx.status).toBe(200);
    const bodyEx = await resEx.json();
    expect(bodyEx.data).toMatchObject({ ok: true, kind: 'exception' });
    expect(captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ tags: expect.objectContaining({ check: 'true' }) }),
    );

    const resMsg = await GET(
      new NextRequest('http://localhost/api/admin/monitoring/sentry-check?kind=message', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    expect(resMsg.status).toBe(200);
    const bodyMsg = await resMsg.json();
    expect(bodyMsg.data).toMatchObject({ ok: true, kind: 'message' });
    expect(captureMessage).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ tags: expect.objectContaining({ check: 'true' }) }),
    );

    const resInvalid = await GET(
      new NextRequest('http://localhost/api/admin/monitoring/sentry-check?kind=other', {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    );
    expect(resInvalid.status).toBe(400);
  });
});
