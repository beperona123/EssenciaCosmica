import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { hashPassword } from '@/lib/auth/password';
import { signAccessToken, verifyAccessToken } from '@/lib/auth/jwt';
import { AuthenticationError, AuthorizationError, RateLimitError } from '@/lib/errors';
import { changePasswordAction, confirmEmailChangeAction, requestEmailChangeAction } from '@/actions/profileActions';
import { GET as dashboardGET } from '@/app/api/admin/dashboard/route';
import { __mockCookieStore } from './__mocks__/next-headers';
import { __clearSentEmails } from './__mocks__/email.service';

/**
 * `fix-auth-session-hardening` (security audit 2026-11-21, SEC-A7/A8/A11):
 * a credential change ends the account's other sessions, a valid login no
 * longer refills the IP budget, and the admin guard re-reads the role.
 */

const EMAIL = 'hardening@test.com';
const PASSWORD = 'Senha@12345';
const NEW_PASSWORD = 'Nova@Senha678';
const CODE = '123456';
const IP = '127.0.0.1';

type Device = { accessToken: string; refreshToken: string };

async function registerBuyer(): Promise<{ userId: string; deviceA: Device }> {
  await redis.set('register_token:tok', EMAIL, 'EX', 1800);
  const deviceA = await AuthService.register(
    {
      agreeToTerms: true as const,
      email: EMAIL,
      password: PASSWORD,
      name: 'Hardening Buyer',
      phone: '11999999999',
      address: { cep: '12345-678', street: 'Rua', number: '1', district: 'Centro', city: 'Cidade', state: 'SP' },
    },
    'tok',
  );
  const user = await db.orm.public.User.where({ email: EMAIL }).first();
  return { userId: user!.id, deviceA };
}

/** The browser of device A, as the server actions see it. */
function signInOnThisBrowser(device: Device) {
  __mockCookieStore.clear();
  __mockCookieStore.set('accessToken', device.accessToken);
  __mockCookieStore.set('refreshToken', device.refreshToken);
}

async function isSignedIn(accessToken: string): Promise<boolean> {
  return (await verifyAccessToken(accessToken, { audience: 'storefront' })) !== null;
}

async function expectEvicted(device: Device) {
  expect(await isSignedIn(device.accessToken)).toBe(false);
  await expect(AuthService.refreshSession(device.refreshToken, 'storefront')).rejects.toThrow(AuthorizationError);
}

async function expectStillSignedIn(previousAccessToken: string, device: Device) {
  const fresh = __mockCookieStore.get('accessToken')?.value;
  expect(fresh).toBeDefined();
  expect(fresh).not.toBe(previousAccessToken);
  expect(await isSignedIn(fresh!)).toBe(true);
  // The device's refresh session survives, so it keeps signing in after 15 minutes.
  const refreshed = await AuthService.refreshSession(device.refreshToken, 'storefront');
  expect(await isSignedIn(refreshed.accessToken)).toBe(true);
}

describe('Credential changes end the account\'s other sessions', () => {
  let userId: string;
  let deviceA: Device;
  let deviceB: Device;

  beforeEach(async () => {
    process.env.MOCK_OTP = CODE;
    __clearSentEmails();
    ({ userId, deviceA } = await registerBuyer());
    deviceB = await AuthService.login(EMAIL, PASSWORD, '198.51.100.7');
  });

  it('a password change evicts the intruder on device B and keeps device A signed in', async () => {
    signInOnThisBrowser(deviceA);

    await expect(changePasswordAction(PASSWORD, NEW_PASSWORD)).resolves.toEqual({ success: true });

    await expectEvicted(deviceB);
    // A's own pre-change token is replaced, not kept.
    expect(await isSignedIn(deviceA.accessToken)).toBe(false);
    await expectStillSignedIn(deviceA.accessToken, deviceA);
    expect(await db.orm.public.Session.where({ userId }).all()).toHaveLength(1);
  });

  it('an e-mail change ends every other device\'s session the same way', async () => {
    signInOnThisBrowser(deviceA);
    await expect(
      requestEmailChangeAction({ currentPassword: PASSWORD, newEmail: 'nova-hardening@test.com' }),
    ).resolves.toEqual({ success: true });

    await expect(confirmEmailChangeAction({ code: CODE })).resolves.toMatchObject({ success: true });

    await expectEvicted(deviceB);
    await expectStillSignedIn(deviceA.accessToken, deviceA);
    expect(await db.orm.public.Session.where({ userId }).all()).toHaveLength(1);
  });

  it('a failed password change (wrong current password) ends nothing', async () => {
    signInOnThisBrowser(deviceA);

    const result = await changePasswordAction('Errada@12345', NEW_PASSWORD);
    expect(result).toMatchObject({ error: expect.any(String) });

    expect(await isSignedIn(deviceB.accessToken)).toBe(true);
    expect(await isSignedIn(deviceA.accessToken)).toBe(true);
    expect(await db.orm.public.Session.where({ userId }).all()).toHaveLength(2);
  });

  it('a password reset also refuses access tokens issued before it', async () => {
    await redis.set('reset_token:rt', EMAIL, 'EX', 600);

    await AuthService.resetPassword(NEW_PASSWORD, 'rt');

    await expectEvicted(deviceA);
    await expectEvicted(deviceB);
    const { accessToken } = await AuthService.login(EMAIL, NEW_PASSWORD, IP);
    expect(await isSignedIn(accessToken)).toBe(true);
  });

  it('a refresh racing the password change leaves device B without a usable token', async () => {
    signInOnThisBrowser(deviceA);

    const [, racedRefresh] = await Promise.allSettled([
      changePasswordAction(PASSWORD, NEW_PASSWORD),
      AuthService.refreshSession(deviceB.refreshToken, 'storefront'),
    ]);

    if (racedRefresh.status === 'fulfilled') {
      expect(await isSignedIn(racedRefresh.value.accessToken)).toBe(false);
      if (racedRefresh.value.refreshToken) {
        await expect(AuthService.refreshSession(racedRefresh.value.refreshToken, 'storefront')).rejects.toThrow(
          AuthorizationError,
        );
      }
    }
    await expectEvicted(deviceB);
  });
});

type ChangeTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Applies `change` in a transaction that stays open (sessions already deleted,
 * not yet committed) while `signIn` checks the old credentials and tries to
 * write its session, then commits. The window code review found: a sign-in
 * that re-read the account inside it saw the uncommitted old values.
 */
async function signInWhileChangeIsOpen<T>(
  change: (tx: ChangeTx) => Promise<void>,
  signIn: () => Promise<T>,
): Promise<PromiseSettledResult<T>> {
  let commit!: () => void;
  const committing = new Promise<void>((resolve) => { commit = resolve; });
  let applied!: () => void;
  const changeApplied = new Promise<void>((resolve) => { applied = resolve; });
  const transaction = db.transaction(async (tx) => {
    await change(tx);
    applied();
    await committing;
  });
  await changeApplied;
  const signing = signIn().then(
    (value): PromiseSettledResult<T> => ({ status: 'fulfilled', value }),
    (reason: unknown): PromiseSettledResult<T> => ({ status: 'rejected', reason }),
  );
  // Long enough for the sign-in to compare the password and reach its session write.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  commit();
  await transaction;
  return signing;
}

describe('A sign-in racing a credential change does not survive it', () => {
  let userId: string;

  beforeEach(async () => {
    process.env.MOCK_OTP = CODE;
    __clearSentEmails();
    ({ userId } = await registerBuyer());
  });

  it('a login with the old password, landing between the change\'s delete and its commit, is refused', async () => {
    const newHash = await hashPassword(NEW_PASSWORD);

    const raced = await signInWhileChangeIsOpen(async (tx) => {
      await tx.orm.public.User.where({ id: userId }).update({ passwordHash: newHash });
      await AuthService.deleteOtherSessions(userId, undefined, tx);
    }, () => AuthService.login(EMAIL, PASSWORD, IP));

    expect(raced.status).toBe('rejected');
    expect(raced.status === 'rejected' && raced.reason).toBeInstanceOf(AuthenticationError);
    expect(await db.orm.public.Session.where({ userId }).all()).toHaveLength(0);
  });

  it('a login with the old e-mail, landing inside an e-mail change, is refused', async () => {
    const raced = await signInWhileChangeIsOpen(async (tx) => {
      await tx.orm.public.User.where({ id: userId }).update({ email: 'race-new@test.com' });
      await AuthService.deleteOtherSessions(userId, undefined, tx);
    }, () => AuthService.login(EMAIL, PASSWORD, IP));

    expect(raced.status).toBe('rejected');
    expect(await db.orm.public.Session.where({ userId }).all()).toHaveLength(0);
  });

  it('an admin sign-in with the old password, landing inside a password change, is refused', async () => {
    const adminId = crypto.randomUUID();
    const adminEmail = 'race-admin@test.com';
    await db.orm.public.User.create({
      id: adminId,
      email: adminEmail,
      name: 'Race Admin',
      passwordHash: await hashPassword(PASSWORD),
      role: 'ADMIN',
      updatedAt: new Date(),
    });
    await AuthService.requestAdminMFA(adminEmail, PASSWORD, IP);
    const newHash = await hashPassword(NEW_PASSWORD);

    const raced = await signInWhileChangeIsOpen(async (tx) => {
      await tx.orm.public.User.where({ id: adminId }).update({ passwordHash: newHash });
      await AuthService.deleteOtherSessions(adminId, undefined, tx);
    }, () => AuthService.verifyAdminMFA(adminEmail, PASSWORD, CODE, IP));

    expect(raced.status).toBe('rejected');
    expect(await db.orm.public.Session.where({ userId: adminId }).all()).toHaveLength(0);
  });
});

describe('Abuse rate limiting keeps the IP counter on success', () => {
  it('a valid login does not refill the IP budget: the 16th attempt from one IP gets 429', async () => {
    const attacker = '203.0.113.50';
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: 'attacker-own@test.com',
      name: 'Attacker',
      passwordHash: await hashPassword(PASSWORD),
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });

    for (let i = 0; i < 14; i++) {
      await expect(AuthService.login(`victim-${i}@test.com`, 'guess', attacker)).rejects.toThrow(
        AuthenticationError,
      );
    }
    // 15th: the attacker's own valid account.
    await expect(AuthService.login('attacker-own@test.com', PASSWORD, attacker)).resolves.toBeDefined();

    // 16th from the same IP, against a fresh e-mail.
    const error = await AuthService.login('victim-15@test.com', 'guess', attacker).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).statusCode).toBe(429);
  });

  it('a successful login still clears that e-mail\'s own counter', async () => {
    await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: 'forgetful@test.com',
      name: 'Forgetful',
      passwordHash: await hashPassword(PASSWORD),
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });
    for (let i = 0; i < 4; i++) {
      await expect(AuthService.login('forgetful@test.com', 'wrong', IP)).rejects.toThrow(AuthenticationError);
    }
    await AuthService.login('forgetful@test.com', PASSWORD, IP);
    // Five more wrong tries fit the per-e-mail limit again (they would be the 6th-10th otherwise).
    for (let i = 0; i < 5; i++) {
      await expect(AuthService.login('forgetful@test.com', 'wrong', IP)).rejects.toThrow(AuthenticationError);
    }
  });
});

describe('Admin requests re-check the account\'s role', () => {
  const ADMIN_EMAIL = 'hardening-admin@test.com';
  const MFA_CODE = process.env.MOCK_OTP ?? CODE;

  function dashboardRequest(accessToken: string) {
    return new NextRequest('http://localhost/api/admin/dashboard', {
      headers: { cookie: `adminAccessToken=${accessToken}` },
    });
  }

  async function adminSession(): Promise<{ id: string; accessToken: string }> {
    const id = crypto.randomUUID();
    await db.orm.public.User.create({
      id,
      email: ADMIN_EMAIL,
      name: 'Hardening Admin',
      passwordHash: await hashPassword(PASSWORD),
      role: 'ADMIN',
      updatedAt: new Date(),
    });
    process.env.MOCK_OTP = MFA_CODE;
    await AuthService.requestAdminMFA(ADMIN_EMAIL, PASSWORD, IP);
    const { accessToken } = await AuthService.verifyAdminMFA(ADMIN_EMAIL, PASSWORD, MFA_CODE, IP);
    return { id, accessToken };
  }

  it('a successful admin sign-in clears its own e-mail counters, so signing in again is never throttled', async () => {
    await adminSession();
    for (let i = 0; i < 5; i++) {
      await AuthService.requestAdminMFA(ADMIN_EMAIL, PASSWORD, IP);
      await expect(AuthService.verifyAdminMFA(ADMIN_EMAIL, PASSWORD, MFA_CODE, IP)).resolves.toBeDefined();
    }
  });

  it('a current admin passes the guard', async () => {
    const { accessToken } = await adminSession();
    expect((await dashboardGET(dashboardRequest(accessToken))).status).toBe(200);
  });

  it('a demoted admin\'s still-valid token is refused', async () => {
    const { id, accessToken } = await adminSession();
    await db.orm.public.User.where({ id }).update({ role: 'CUSTOMER' });

    expect((await dashboardGET(dashboardRequest(accessToken))).status).toBe(403);
  });

  it('a correctly signed admin token naming an unknown account is refused', async () => {
    const forged = await signAccessToken(
      { userId: crypto.randomUUID(), role: 'ADMIN', firstName: 'Ghost', authProvider: 'LOCAL' },
      'admin',
    );

    expect((await dashboardGET(dashboardRequest(forged))).status).toBe(403);
  });
});
