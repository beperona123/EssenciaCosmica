/**
 * fix-address-and-otp-races: two identical requests at once must have one effect.
 *
 * `Promise.all` alone tends to serialize locally, so each test holds both calls
 * at a barrier placed right after their "read" step (the same technique as
 * auth-session-races.integration.ts). Without an atomic guard both callers have
 * read the pre-write state when released; with the fix only one wins.
 */
import crypto from 'crypto';
import { AddressService } from '@/services/address.service';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { ConflictError } from '@/lib/errors';

const ADDRESS = { cep: '01001-000', street: 'A', number: '1', district: 'B', city: 'C', state: 'SP' };

/** Holds every arrival until `parties` have arrived (or 1 s passes, so a fixed path that never reaches it can't hang). */
function barrier(parties = 2) {
  let arrived = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const timer = setTimeout(() => release(), 1000);
  return async () => {
    arrived += 1;
    if (arrived >= parties) { clearTimeout(timer); release(); }
    await gate;
  };
}

const ORIGINAL_ASSERT_CEP = AddressService.assertMatchesCep;
const ORIGINAL_GET = redis.get;

afterEach(() => {
  AddressService.assertMatchesCep = ORIGINAL_ASSERT_CEP;
  redis.get = ORIGINAL_GET;
});

/** Pauses address writes after the count / main-flag read, at the CEP check. */
function holdAtCepCheck() {
  const wait = barrier();
  AddressService.assertMatchesCep = (async () => {
    await wait();
    return { ibge: null };
  }) as typeof AddressService.assertMatchesCep;
}

/** Pauses `redis.get` on keys with the given prefix. */
function holdRedisGet(prefix: string) {
  const wait = barrier();
  const original = ORIGINAL_GET.bind(redis) as (...args: unknown[]) => Promise<string | null>;
  redis.get = (async (...args: unknown[]) => {
    if (String(args[0]).startsWith(prefix)) await wait();
    return original(...args);
  }) as unknown as typeof redis.get;
}

function settledCounts(results: PromiseSettledResult<unknown>[]) {
  return {
    ok: results.filter((r) => r.status === 'fulfilled').length,
    failed: results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[],
  };
}

async function createUser(email: string) {
  return db.orm.public.User.create({
    id: crypto.randomUUID(),
    name: 'Race User',
    email,
    phone: '11999999999',
    cpf: Math.floor(Math.random() * 100000000000).toString().padStart(11, '0'),
    updatedAt: new Date(),
  });
}

describe('address races', () => {
  let userId: string;

  beforeEach(async () => {
    await db.runtime().execute(db.sql.public.Address.delete().build());
    await db.runtime().execute(db.sql.public.User.delete().build());
    userId = (await createUser(`race-${crypto.randomUUID()}@test.com`)).id;
  });

  const countAddresses = async () =>
    (await db.orm.public.Address.where({ userId }).all()).length;
  const countMain = async () =>
    (await db.orm.public.Address.where({ userId, isMain: true }).all()).length;

  it('two concurrent creates at 5 addresses leave 6, and one is refused', async () => {
    for (let i = 0; i < 5; i++) await AddressService.createAddress(userId, ADDRESS);
    holdAtCepCheck();

    const { ok, failed } = settledCounts(await Promise.allSettled([
      AddressService.createAddress(userId, ADDRESS),
      AddressService.createAddress(userId, ADDRESS),
    ]));

    expect(await countAddresses()).toBe(6);
    expect(ok).toBe(1);
    expect(failed[0]?.reason).toBeInstanceOf(ConflictError);
  });

  it('two concurrent "make main" creates leave exactly one main address', async () => {
    await AddressService.createAddress(userId, ADDRESS);
    holdAtCepCheck();

    await Promise.allSettled([
      AddressService.createAddress(userId, { ...ADDRESS, isMain: true }),
      AddressService.createAddress(userId, { ...ADDRESS, isMain: true }),
    ]);

    expect(await countMain()).toBe(1);
  });

  it('two concurrent "make main" updates leave exactly one main address', async () => {
    await AddressService.createAddress(userId, ADDRESS);
    const b = await AddressService.createAddress(userId, ADDRESS);
    const c = await AddressService.createAddress(userId, ADDRESS);
    holdAtCepCheck();

    // A CEP change routes both updates through the CEP check, where they are held.
    await Promise.allSettled([
      AddressService.updateAddress(userId, b.id, { isMain: true, cep: '01002-000' }),
      AddressService.updateAddress(userId, c.id, { isMain: true, cep: '01002-000' }),
    ]);

    expect(await countMain()).toBe(1);
  });

  it('the database refuses a second main address for the same user', async () => {
    await AddressService.createAddress(userId, ADDRESS);

    await expect(
      db.orm.public.Address.create({ id: crypto.randomUUID(), userId, ...ADDRESS, isMain: true }),
    ).rejects.toThrow();
  });
});

describe('OTP and one-shot token races', () => {
  const code = '123456';

  it('one correct register OTP, submitted twice at once, mints one token', async () => {
    const email = `otp-${crypto.randomUUID()}@test.com`;
    await redis.set(`otp:register:${AuthService.hashValue(email)}`, AuthService.hashValue(code), 'EX', 600);
    holdRedisGet('otp:register:');

    const results = await Promise.allSettled([
      AuthService.verifyRegisterOTP(email, code),
      AuthService.verifyRegisterOTP(email, code),
    ]);

    const tokens = results.filter((r) => r.status === 'fulfilled' && r.value.registerToken);
    expect(tokens).toHaveLength(1);
  });

  it('one correct reset OTP, submitted twice at once, mints one token', async () => {
    const email = `otp-${crypto.randomUUID()}@test.com`;
    await redis.set(`otp:reset:${AuthService.hashValue(email)}`, AuthService.hashValue(code), 'EX', 600);
    holdRedisGet('otp:reset:');

    const results = await Promise.allSettled([
      AuthService.verifyPasswordResetOTP(email, code),
      AuthService.verifyPasswordResetOTP(email, code),
    ]);

    const tokens = results.filter((r) => r.status === 'fulfilled' && r.value.resetToken);
    expect(tokens).toHaveLength(1);
  });

  it('one reset token, used twice at once, resets the password once', async () => {
    const email = `reset-${crypto.randomUUID()}@test.com`;
    await createUser(email);
    const token = crypto.randomUUID();
    await redis.set(`reset_token:${token}`, email, 'EX', 600);
    holdRedisGet('reset_token:');

    const { ok } = settledCounts(await Promise.allSettled([
      AuthService.resetPassword('Senha-forte-1', token),
      AuthService.resetPassword('Senha-forte-2', token),
    ]));

    expect(ok).toBe(1);
  });
});
