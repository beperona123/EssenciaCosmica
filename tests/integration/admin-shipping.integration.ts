import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth/password';
import { BRAZILIAN_STATES } from '@/features/admin/schemas/shipping.schema';
import { GET as shippingGET, PATCH as shippingBulkPATCH } from '@/app/api/admin/shipping/route';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

// `ShippingRule` is not covered by the standard `@/lib/prisma` client (only
// `db.orm` from `@/prisma/db` models it) and isn't truncated by the global
// integration `beforeEach` (no FK relation to User/Order), so tests read it
// back and reset it via raw SQL.
interface ShippingRuleRow {
  id: string;
  state: string;
  price: string;
  isActive: boolean;
}

async function adminToken(): Promise<string> {
  const email = `admin-shipping-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Shipping Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function get(token: string) {
  return Promise.resolve(
    shippingGET(
      new NextRequest('http://localhost/api/admin/shipping', {
        headers: { cookie: `accessToken=${token}` },
      }),
    ),
  );
}

function bulkPatch(token: string, updates: unknown) {
  return Promise.resolve(
    shippingBulkPATCH(
      new NextRequest('http://localhost/api/admin/shipping', {
        method: 'PATCH',
        headers: { cookie: `accessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ updates }),
      }),
    ),
  );
}

async function resetStates(states: readonly string[]): Promise<void> {
  const list = states.map((s) => `'${s}'`).join(',');
  await prisma.$executeRawUnsafe(`DELETE FROM "ShippingRule" WHERE state IN (${list});`);
}

async function findState(state: string): Promise<ShippingRuleRow | undefined> {
  const rows = await prisma.$queryRawUnsafe<ShippingRuleRow[]>(
    `SELECT id, state, price::text as price, "isActive" FROM "ShippingRule" WHERE state = $1;`,
    state,
  );
  return rows[0];
}

async function countStates(states: readonly string[]): Promise<number> {
  const list = states.map((s) => `'${s}'`).join(',');
  const rows = await prisma.$queryRawUnsafe<{ count: string }[]>(
    `SELECT COUNT(*)::text as count FROM "ShippingRule" WHERE state IN (${list});`,
  );
  return Number(rows[0].count);
}

describe('GET /api/admin/shipping — missing-state backfill (DB integration)', () => {
  afterEach(async () => {
    await resetStates(BRAZILIAN_STATES);
  });

  it('backfills every missing state at price 0 and returns all 27 states', async () => {
    await resetStates(BRAZILIAN_STATES);

    const res = await get(await adminToken());
    expect(res.status).toBe(200);
    const { data } = await res.json();

    expect(data).toHaveLength(27);
    const byState = Object.fromEntries((data as { state: string; price: unknown; isActive: boolean }[]).map((r) => [r.state, r]));
    for (const state of BRAZILIAN_STATES) {
      expect(byState[state]).toBeDefined();
      expect(Number(byState[state].price)).toBe(0);
      expect(byState[state].isActive).toBe(true);
    }

    expect(await countStates(BRAZILIAN_STATES)).toBe(27);
  });

  it("preserves an existing rule's stored price and isActive instead of overwriting it", async () => {
    await resetStates(BRAZILIAN_STATES);
    await db.orm.public.ShippingRule.create({
      id: crypto.randomUUID(),
      state: 'SP',
      price: '45.90' as unknown as never,
      isActive: false,
    });

    const res = await get(await adminToken());
    const { data } = await res.json();

    const sp = (data as { state: string; price: unknown; isActive: boolean }[]).find((r) => r.state === 'SP');
    expect(sp).toBeDefined();
    expect(Number(sp!.price)).toBe(45.9);
    expect(sp!.isActive).toBe(false);
    expect(data).toHaveLength(27);
  });
});

describe('PATCH /api/admin/shipping — bulk upsert (DB integration)', () => {
  afterEach(async () => {
    await resetStates(['SP', 'RJ', 'MG', 'BA']);
  });

  it('upserts each listed state and leaves the others unchanged', async () => {
    await resetStates(['SP', 'RJ', 'BA']);
    await db.orm.public.ShippingRule.create({
      id: crypto.randomUUID(),
      state: 'BA',
      price: '12.00' as unknown as never,
      isActive: true,
    });
    const token = await adminToken();

    const res = await bulkPatch(token, [
      { state: 'SP', price: 30, isActive: true },
      { state: 'RJ', price: 22.5, isActive: false },
    ]);
    expect(res.status).toBe(200);

    const sp = await findState('SP');
    const rj = await findState('RJ');
    const ba = await findState('BA');

    expect(Number(sp!.price)).toBe(30);
    expect(sp!.isActive).toBe(true);
    expect(Number(rj!.price)).toBe(22.5);
    expect(rj!.isActive).toBe(false);
    // BA was not in the update list — untouched.
    expect(Number(ba!.price)).toBe(12);
    expect(ba!.isActive).toBe(true);
  });

  it('creates the rule when the state has no existing row yet', async () => {
    await resetStates(['MG']);
    const token = await adminToken();

    const res = await bulkPatch(token, [{ state: 'MG', price: 18, isActive: true }]);
    expect(res.status).toBe(200);

    const mg = await findState('MG');
    expect(mg).toBeDefined();
    expect(Number(mg!.price)).toBe(18);
  });

  it('rejects an unknown state code and writes nothing', async () => {
    const token = await adminToken();
    const before = await countStates(BRAZILIAN_STATES);

    const res = await bulkPatch(token, [{ state: 'ZZ', price: 10 }]);
    expect(res.status).toBe(400);

    expect(await countStates(BRAZILIAN_STATES)).toBe(before);
  });

  it('rejects a negative price and writes nothing', async () => {
    await resetStates(['SP']);
    const token = await adminToken();

    const res = await bulkPatch(token, [{ state: 'SP', price: -5 }]);
    expect(res.status).toBe(400);

    expect(await findState('SP')).toBeUndefined();
  });
});
