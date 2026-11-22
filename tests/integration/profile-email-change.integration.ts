import { AuthService } from '@/services/auth.service';
import { EmailChangeService } from '@/services/auth/emailChange.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { ApplicationError, AuthenticationError, AuthorizationError, RateLimitError, ValidationError } from '@/lib/errors';
import { isUniqueViolation } from '@/lib/isUniqueViolation';
import { __clearSentEmails, __sentEmails, __setFailNextEmailSend } from './__mocks__/email.service';

const OLD_EMAIL = 'antiga@test.com';
const NEW_EMAIL = 'nova@test.com';
const PASSWORD = 'Senha@12345';
const CODE = '123456';
const IP = '127.0.0.1';
const WRONG_CODE = '654321';

/** The refresh token of the device that registered (the one changing the e-mail). */
let thisDeviceRefreshToken: string;

async function registerBuyer(email: string): Promise<string> {
  await redis.set('register_token:tok', email, 'EX', 1800);
  ({ refreshToken: thisDeviceRefreshToken } = await AuthService.register(
    {
      agreeToTerms: true as const,
      email,
      password: PASSWORD,
      name: 'Buyer Test',
      phone: '11999999999',
      address: { cep: '12345-678', street: 'Rua', number: '1', district: 'Centro', city: 'Cidade', state: 'SP' },
    },
    'tok',
  ));
  const user = await db.orm.public.User.where({ email }).first();
  return user!.id;
}

async function caught(promise: Promise<unknown>): Promise<ApplicationError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApplicationError) return error;
    throw error;
  }
  throw new Error('expected a rejection');
}

const request = (userId: string, newEmail = NEW_EMAIL, currentPassword = PASSWORD) =>
  EmailChangeService.requestEmailChange(userId, { currentPassword, newEmail }, IP);

describe('Profile e-mail change (real PostgreSQL + Redis)', () => {
  let userId: string;

  beforeEach(async () => {
    process.env.MOCK_OTP = CODE;
    __clearSentEmails();
    userId = await registerBuyer(OLD_EMAIL);
  });

  it('changes the e-mail end to end: password, code to the new address, swap, notice to the old one', async () => {
    await request(userId);
    expect(__sentEmails()).toEqual([{ kind: 'otp', to: NEW_EMAIL, detail: 'email-change' }]);
    // The e-mail is still the old one until the code is entered.
    expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);

    await expect(EmailChangeService.confirmEmailChange(userId, CODE)).resolves.toEqual({ email: NEW_EMAIL });

    expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(NEW_EMAIL);
    expect(__sentEmails()).toContainEqual({ kind: 'email-changed-notice', to: OLD_EMAIL, detail: NEW_EMAIL });
    expect(await redis.get(`otp:email_change:${userId}`)).toBeNull();
  });

  it('keeps the session and the account data, and later sign-ins use the new e-mail only', async () => {
    const sessionsBefore = await db.orm.public.Session.where({ userId }).all();
    await request(userId);
    // This device's session is the one kept (other devices' end: auth-session-hardening.integration.ts).
    await EmailChangeService.confirmEmailChange(userId, CODE, thisDeviceRefreshToken);

    expect(await db.orm.public.Session.where({ userId }).all()).toHaveLength(sessionsBefore.length);
    expect(await db.orm.public.Address.where({ userId }).all()).toHaveLength(1);

    const { accessToken } = await AuthService.login(NEW_EMAIL, PASSWORD, IP);
    expect(accessToken).toBeDefined();
    const signedIn = await db.orm.public.User.where({ email: NEW_EMAIL }).first();
    expect(signedIn!.id).toBe(userId);
    await expect(AuthService.login(OLD_EMAIL, PASSWORD, IP)).rejects.toThrow(AuthenticationError);
  });

  it('a wrong current password sends nothing and stores nothing', async () => {
    const error = await caught(request(userId, NEW_EMAIL, 'Errada@12345'));

    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect(__sentEmails()).toEqual([]);
    expect(await redis.get(`otp:email_change:${userId}`)).toBeNull();
  });

  it('the current e-mail as the new one is refused and sends nothing', async () => {
    await expect(request(userId, ' ANTIGA@test.com ')).rejects.toThrow(ValidationError);
    expect(__sentEmails()).toEqual([]);
  });

  it('a Google account cannot start a change', async () => {
    await AuthService.googleLoginOrRegister('google@test.com', 'Google User');
    const google = await db.orm.public.User.where({ email: 'google@test.com' }).first();

    const error = await caught(request(google!.id));

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error.code).toBe('EMAIL_CHANGE_NOT_ALLOWED');
    expect(__sentEmails()).toEqual([]);
  });

  it('an admin account cannot start a change', async () => {
    await db.orm.public.User.where({ id: userId }).update({ role: 'ADMIN' });

    const error = await caught(request(userId));

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error.code).toBe('EMAIL_CHANGE_NOT_ALLOWED');
    expect(__sentEmails()).toEqual([]);
  });

  describe('an e-mail that belongs to another account', () => {
    beforeEach(async () => {
      await registerBuyer(NEW_EMAIL);
      __clearSentEmails();
    });

    it('looks the same to the buyer; its owner gets the notice, no code is sent', async () => {
      await expect(request(userId)).resolves.toBeUndefined();

      expect(__sentEmails()).toEqual([{ kind: 'existing-account-notice', to: NEW_EMAIL }]);
    });

    it('no code completes the change, not even the mock one, and nothing changes', async () => {
      await request(userId);

      for (const code of [CODE, WRONG_CODE]) {
        expect((await caught(EmailChangeService.confirmEmailChange(userId, code))).code).toBe('OTP_INVALID');
      }
      expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
      expect(__sentEmails().filter((mail) => mail.kind === 'email-changed-notice')).toEqual([]);
    });

    it('an account that appears after the code was sent still blocks the swap', async () => {
      await db.orm.public.User.where({ email: NEW_EMAIL }).delete();
      await request(userId);
      await registerBuyer(NEW_EMAIL);

      const error = await caught(EmailChangeService.confirmEmailChange(userId, CODE));

      expect(error.code).toBe('EMAIL_IN_USE');
      expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
    });
  });

  describe('codes', () => {
    it('a wrong code changes nothing and the right one still works afterwards', async () => {
      await request(userId);

      const error = await caught(EmailChangeService.confirmEmailChange(userId, WRONG_CODE));
      expect(error.code).toBe('OTP_INVALID');
      expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);

      await expect(EmailChangeService.confirmEmailChange(userId, CODE)).resolves.toEqual({ email: NEW_EMAIL });
    });

    it('a code works once', async () => {
      await request(userId);
      await EmailChangeService.confirmEmailChange(userId, CODE);

      const error = await caught(EmailChangeService.confirmEmailChange(userId, CODE));

      expect(error.code).toBe('OTP_EXPIRED');
    });

    it('an expired code (gone from Redis after 15 minutes) changes nothing', async () => {
      await request(userId);
      const ttl = await redis.ttl(`otp:email_change:${userId}`);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(900);
      await redis.del(`otp:email_change:${userId}`);

      const error = await caught(EmailChangeService.confirmEmailChange(userId, CODE));

      expect(error.code).toBe('OTP_EXPIRED');
      expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
    });

    it('too many wrong codes invalidate the code: even the right one no longer works', async () => {
      await request(userId);

      for (let attempt = 0; attempt < 4; attempt++) {
        expect((await caught(EmailChangeService.confirmEmailChange(userId, WRONG_CODE))).code).toBe('OTP_INVALID');
      }
      await expect(EmailChangeService.confirmEmailChange(userId, WRONG_CODE)).rejects.toThrow(RateLimitError);

      expect(await redis.get(`otp:email_change:${userId}`)).toBeNull();
      await expect(EmailChangeService.confirmEmailChange(userId, CODE)).rejects.toThrow(RateLimitError);
      expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
    });

    it('after a lockout, a new code works: the request clears the wrong-code counter', async () => {
      await request(userId);
      for (let attempt = 0; attempt < 4; attempt++) {
        await caught(EmailChangeService.confirmEmailChange(userId, WRONG_CODE));
      }
      await expect(EmailChangeService.confirmEmailChange(userId, WRONG_CODE)).rejects.toThrow(RateLimitError);

      await request(userId);

      await expect(EmailChangeService.confirmEmailChange(userId, CODE)).resolves.toEqual({ email: NEW_EMAIL });
    });

    it('a new request replaces the pending code and its address', async () => {
      await request(userId, 'primeira@test.com');
      await request(userId, 'segunda@test.com');

      await expect(EmailChangeService.confirmEmailChange(userId, CODE)).resolves.toEqual({ email: 'segunda@test.com' });
    });

    it("another account's pending code cannot be used by this one", async () => {
      const otherId = await registerBuyer('outra@test.com');
      await request(otherId, 'outra-nova@test.com');

      const error = await caught(EmailChangeService.confirmEmailChange(userId, CODE));

      expect(error.code).toBe('OTP_EXPIRED');
      expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
    });
  });

  it("recognises the real driver's unique-index error on User.email (what stops two concurrent changes to one address)", async () => {
    await registerBuyer(NEW_EMAIL);

    const failure = await db.orm.public.User.where({ id: userId }).update({ email: NEW_EMAIL }).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).not.toBeNull();
    expect(isUniqueViolation(failure, 'User_email_key')).toBe(true);
    expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
  });

  it('limits code requests per account', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(userId, `alvo${attempt}@test.com`);
    }
    await expect(request(userId, 'alvo9@test.com')).rejects.toThrow(RateLimitError);
  });

  it('a failed code email looks like a delivery failure and leaves the e-mail unchanged', async () => {
    __setFailNextEmailSend(true);

    const error = await caught(request(userId));

    expect(error.code).toBe('EMAIL_DELIVERY_FAILED');
    expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(OLD_EMAIL);
  });

  it('a failed notice to the old address does not undo the change', async () => {
    await request(userId);
    __setFailNextEmailSend(true);

    await expect(EmailChangeService.confirmEmailChange(userId, CODE)).resolves.toEqual({ email: NEW_EMAIL });

    expect((await db.orm.public.User.where({ id: userId }).first())!.email).toBe(NEW_EMAIL);
  });
});
