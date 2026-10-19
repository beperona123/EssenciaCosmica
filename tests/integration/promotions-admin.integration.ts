import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { GET as promotionsGET, POST as promotionsPOST } from '@/app/api/admin/promotions/route';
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
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
}

function list(token: string, params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  return Promise.resolve(
    promotionsGET(
      new NextRequest(`http://localhost/api/admin/promotions?${qs}`, {
        headers: { cookie: `adminAccessToken=${token}` },
      }),
    ),
  );
}

function read(token: string, id: string) {
  return Promise.resolve(
    promotionGET(
      new NextRequest(`http://localhost/api/admin/promotions/${id}`, {
        headers: { cookie: `adminAccessToken=${token}` },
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
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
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

describe('POST /api/admin/promotions — code/target consistency (DB integration)', () => {
  it('rejects a non-automatic promotion with no code', async () => {
    const token = await adminToken();

    const res = await create(token, {
      ...baseCoupon,
      code: undefined,
      isAutomatic: false,
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('nulls the code on an automatic promotion even when one is submitted', async () => {
    const token = await adminToken();

    const res = await create(token, {
      ...baseCoupon,
      code: `AUTO-${crypto.randomUUID().slice(0, 8)}`,
      isAutomatic: true,
    });
    expect(res.status).toBe(201);

    const { data } = await res.json();
    expect(data.code).toBeNull();

    const stored = await db.orm.public.Promotion.where({ id: data.id }).first();
    expect(stored?.code ?? null).toBeNull();
  });

  it('rejects a SPECIFIC_PRODUCT promotion with no targetProductId', async () => {
    const token = await adminToken();

    const res = await create(token, {
      ...baseCoupon,
      code: `TGT-${crypto.randomUUID().slice(0, 8)}`,
      targetType: 'SPECIFIC_PRODUCT',
      targetProductId: undefined,
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST/PATCH /api/admin/promotions — code uniqueness (DB integration)', () => {
  it('rejects creating a promotion whose code is already in use', async () => {
    const token = await adminToken();
    const code = `DUP-${crypto.randomUUID().slice(0, 8)}`;

    const first = await create(token, { ...baseCoupon, code });
    expect(first.status).toBe(201);

    const second = await create(token, { ...baseCoupon, name: 'Outro Cupom', code });
    expect(second.status).toBe(409);
    const body = await second.json();
    expect(body.code).toBe('PROMOTION_CODE_TAKEN');

    // Only the first promotion persisted with this code.
    const all = await db.orm.public.Promotion.where({ code }).all();
    expect(all.length).toBe(1);
  });

  it('rejects updating a promotion to a code already used by another promotion', async () => {
    const token = await adminToken();
    const takenCode = `TAKEN-${crypto.randomUUID().slice(0, 8)}`;
    const ownCode = `OWN-${crypto.randomUUID().slice(0, 8)}`;

    await create(token, { ...baseCoupon, code: takenCode });
    const owner = await create(token, { ...baseCoupon, code: ownCode }).then((r) => r.json());

    const res = await patch(token, owner.data.id, { code: takenCode });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('PROMOTION_CODE_TAKEN');

    const stored = await db.orm.public.Promotion.where({ id: owner.data.id }).first();
    expect(stored?.code).toBe(ownCode);
  });

  it('allows patching a promotion with its own unchanged code', async () => {
    const token = await adminToken();
    const code = `SELF-${crypto.randomUUID().slice(0, 8)}`;

    const created = await create(token, { ...baseCoupon, code }).then((r) => r.json());

    const res = await patch(token, created.data.id, { code, name: 'Nome Atualizado' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.code).toBe(code);
    expect(data.name).toBe('Nome Atualizado');
  });
});

describe('GET /api/admin/promotions — DB-level filtering and pagination (DB integration)', () => {
  it('filters by isActive and isAutomatic at the DB query level', async () => {
    const token = await adminToken();
    const suffix = crypto.randomUUID().slice(0, 8);

    await create(token, { ...baseCoupon, code: `FLT-ACTIVE-${suffix}`, isActive: true });
    await create(token, { ...baseCoupon, code: `FLT-INACTIVE-${suffix}`, isActive: false });
    await create(token, { ...baseCoupon, code: undefined, name: `Auto ${suffix}`, isAutomatic: true, isActive: true });

    const activeRes = await list(token, { limit: '100', isActive: 'true' }).then((r) => r.json());
    const activeCodes = (activeRes.data as { code: string | null }[]).map((p) => p.code);
    expect(activeCodes).toContain(`FLT-ACTIVE-${suffix}`);
    expect(activeCodes).not.toContain(`FLT-INACTIVE-${suffix}`);

    const automaticRes = await list(token, { limit: '100', isAutomatic: 'true' }).then((r) => r.json());
    const automaticNames = (automaticRes.data as { name: string }[]).map((p) => p.name);
    expect(automaticNames).toContain(`Auto ${suffix}`);
  });

  it('paginates at the DB query level — page 1 and page 2 partition the same filtered set', async () => {
    const token = await adminToken();
    const suffix = crypto.randomUUID().slice(0, 8);

    for (let i = 0; i < 3; i++) {
      await create(token, { ...baseCoupon, code: `PAGE-${suffix}-${i}`, name: `Page Test ${suffix}` });
    }

    const page1 = await list(token, { limit: '2', page: '1', isActive: 'true' }).then((r) => r.json());
    const page2 = await list(token, { limit: '2', page: '2', isActive: 'true' }).then((r) => r.json());

    const ours = (codes: { code: string | null }[]) =>
      codes.filter((p) => p.code?.startsWith(`PAGE-${suffix}-`)).map((p) => p.code);

    expect(page1.data.length).toBeLessThanOrEqual(2);
    // No overlap between the two pages, and together they account for every
    // one of our 3 seeded promotions.
    const seen = new Set([...ours(page1.data), ...ours(page2.data)]);
    expect(seen.size).toBe(3);
    expect(page1.total).toBe(page2.total);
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
