import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { POST as promotionsPOST } from '@/app/api/admin/promotions/route';
import {
  GET as promotionGET,
  PATCH as promotionPATCH,
} from '@/app/api/admin/promotions/[id]/route';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-promos-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Promos Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function create(token: string, body: unknown) {
  return Promise.resolve(
    promotionsPOST(
      new NextRequest('http://localhost/api/admin/promotions', {
        method: 'POST',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

function read(token: string, id: string) {
  return Promise.resolve(
    promotionGET(
      new NextRequest(`http://localhost/api/admin/promotions/${id}`, {
        headers: { cookie: `accessToken=${token}` },
      }),
      params(id),
    ),
  );
}

function patch(token: string, id: string, body: unknown) {
  return Promise.resolve(
    promotionPATCH(
      new NextRequest(`http://localhost/api/admin/promotions/${id}`, {
        method: 'PATCH',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      params(id),
    ),
  );
}

const baseCoupon = {
  name: 'Cupom Teste',
  code: 'TESTE10',
  isAutomatic: false,
  discountType: 'PERCENTAGE' as const,
  value: 10,
  targetType: 'CART_TOTAL' as const,
};

describe('POST /api/admin/promotions — usage limits, stacking, minimumQuantity (DB integration)', () => {
  it('accepts and persists usageLimit, usageLimitPerUser, minimumQuantity and stackable', async () => {
    const token = await adminToken();

    const res = await create(token, {
      ...baseCoupon,
      code: `LIMIT-${crypto.randomUUID().slice(0, 8)}`,
      usageLimit: 100,
      usageLimitPerUser: 2,
      minimumQuantity: 3,
      stackable: false,
    });
    expect(res.status).toBe(201);

    const { data } = await res.json();
    expect(data.usageLimit).toBe(100);
    expect(data.usageLimitPerUser).toBe(2);
    expect(data.minimumQuantity).toBe(3);
    expect(data.stackable).toBe(false);

    const stored = await db.orm.public.Promotion.where({ id: data.id }).first();
    expect(stored?.usageLimit).toBe(100);
    expect(stored?.usageLimitPerUser).toBe(2);
    expect(stored?.minimumQuantity).toBe(3);
    expect(stored?.stackable).toBe(false);
  });

  it('defaults stackable to true and both usage limits to null when omitted', async () => {
    const token = await adminToken();

    const res = await create(token, {
      ...baseCoupon,
      code: `PLAIN-${crypto.randomUUID().slice(0, 8)}`,
    });
    expect(res.status).toBe(201);

    const { data } = await res.json();
    expect(data.stackable).toBe(true);
    expect(data.usageLimit ?? null).toBeNull();
    expect(data.usageLimitPerUser ?? null).toBeNull();
  });

  it.each([
    ['zero usageLimit', { usageLimit: 0 }],
    ['negative usageLimit', { usageLimit: -1 }],
    ['fractional usageLimit', { usageLimit: 1.5 }],
    ['zero usageLimitPerUser', { usageLimitPerUser: 0 }],
    ['negative usageLimitPerUser', { usageLimitPerUser: -3 }],
    ['fractional minimumQuantity', { minimumQuantity: 2.5 }],
    ['zero minimumQuantity', { minimumQuantity: 0 }],
  ])('rejects %s with a validation error', async (_label, override) => {
    const token = await adminToken();

    const res = await create(token, {
      ...baseCoupon,
      code: `BAD-${crypto.randomUUID().slice(0, 8)}`,
      ...override,
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET/PATCH /api/admin/promotions/[id] round-trip (DB integration)', () => {
  it('round-trips a promotion created with usageLimitPerUser and stackable: false', async () => {
    const token = await adminToken();

    const created = await create(token, {
      ...baseCoupon,
      code: `RT-${crypto.randomUUID().slice(0, 8)}`,
      usageLimitPerUser: 1,
      stackable: false,
    }).then((r) => r.json());

    const fetched = await read(token, created.data.id).then((r) => r.json());
    expect(fetched.data.usageLimitPerUser).toBe(1);
    expect(fetched.data.stackable).toBe(false);

    // Saving the same values back leaves them unchanged.
    const patched = await patch(token, created.data.id, {
      usageLimitPerUser: 1,
      stackable: false,
    }).then((r) => r.json());
    expect(patched.data.usageLimitPerUser).toBe(1);
    expect(patched.data.stackable).toBe(false);
  });

  it('rejects a non-positive limit on update', async () => {
    const token = await adminToken();

    const created = await create(token, {
      ...baseCoupon,
      code: `RTP-${crypto.randomUUID().slice(0, 8)}`,
    }).then((r) => r.json());

    const res = await patch(token, created.data.id, { usageLimit: 0 });
    expect(res.status).toBe(400);
  });
});
