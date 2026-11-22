import crypto from 'crypto';
import { z } from 'zod';
import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';
import { mockOtp } from '@/lib/env';
import { comparePassword } from '@/lib/auth/password';
import { revokeAccessTokensIssuedBefore } from '@/lib/auth/jwt';
import { RateLimiter } from '@/lib/rateLimiter';
import { isUniqueViolation } from '@/lib/isUniqueViolation';
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  ValidationError,
  logServerError,
} from '@/lib/errors';
import {
  sendEmailChangedNoticeEmail,
  sendExistingAccountNoticeEmail,
  sendOTPEmail,
} from '@/services/email.service';
import { AuthService, otpExpiredError, otpInvalidError } from '@/services/auth.service';
import { OTP_TTL_SECONDS } from '@/services/otpConfig';
import { authProviderOf } from '@/lib/auth/authProvider';

const PENDING_KEY_PREFIX = 'otp:email_change:';
const RATE_WINDOW_SECONDS = 900;

const INVALID_CURRENT_PASSWORD_MESSAGE = 'Senha atual incorreta.';
const NOT_ALLOWED_MESSAGE = 'Sua conta entra com o Google, e o e-mail vem dela. Ele não pode ser alterado aqui.';
const ADMIN_NOT_ALLOWED_MESSAGE = 'O e-mail de uma conta administrativa não pode ser alterado aqui.';
const SAME_EMAIL_MESSAGE = 'Este já é o e-mail da sua conta.';
const EMAIL_IN_USE_MESSAGE = 'Este e-mail passou a ser usado por outra conta. Escolha outro e peça um novo código.';
const TOO_MANY_WRONG_CODES_MESSAGE = 'Muitas tentativas incorretas. O código foi invalidado.';
const EMAIL_DELIVERY_FAILED_MESSAGE = 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.';

/** What a pending change keeps in Redis: the code's hash (never the code) and the address it was sent to. */
const pendingChangeSchema = z.object({
  codeHash: z.string().regex(/^[0-9a-f]{64}$/),
  newEmail: z.string().min(1),
});
type PendingChange = z.infer<typeof pendingChangeSchema>;

function pendingKey(userId: string): string {
  return `${PENDING_KEY_PREFIX}${userId}`;
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/**
 * Sends the code or the existing-account notice so that a failure looks the
 * same whichever it was, and can't reveal that the address has an account
 * (as `deliverRegistrationEmail` does for sign-up).
 */
async function deliverRequestEmail(send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new ExternalServiceError(`E-mail change email not delivered: ${detail}`, {
      code: 'EMAIL_DELIVERY_FAILED',
      userMessage: EMAIL_DELIVERY_FAILED_MESSAGE,
      cause,
    });
  }
}

/**
 * profile "Change the account e-mail": a password account proves its current
 * password, gets a 6-digit code at the new address, and the code swaps the
 * account e-mail. Sessions carry the user id, not the e-mail, so the buyer
 * stays signed in.
 */
export class EmailChangeService {
  /**
   * Verifies the current password and sends a code to `newEmail`. When that
   * address already has an account, its owner gets the existing-account
   * notice instead and an entry no code can match is stored, so the answer
   * and the code step are the same either way (design D2).
   */
  static async requestEmailChange(
    userId: string,
    input: { currentPassword: string; newEmail: string },
    ip: string,
  ): Promise<void> {
    const newEmail = input.newEmail.trim().toLowerCase();

    // Before the password check, so it also bounds password guessing.
    await RateLimiter.check({
      prefix: 'email_change_request',
      ip,
      identifier: userId,
      ipLimit: 10,
      identifierLimit: 5,
      windowSeconds: RATE_WINDOW_SECONDS,
    });

    const user = await db.orm.public.User.where({ id: userId }).first();
    if (!user) throw new NotFoundError('Usuário não encontrado');

    // design D3: a Google account's e-mail comes from Google.
    if (authProviderOf(user.authProvider) === 'GOOGLE' || !user.passwordHash) {
      throw new AuthorizationError(NOT_ALLOWED_MESSAGE, 'EMAIL_CHANGE_NOT_ALLOWED');
    }

    // An admin's address receives the admin MFA code: moving it would need a
    // second factor this flow doesn't have.
    if (user.role === 'ADMIN') {
      throw new AuthorizationError(ADMIN_NOT_ALLOWED_MESSAGE, 'EMAIL_CHANGE_NOT_ALLOWED');
    }

    if (!(await comparePassword(input.currentPassword, user.passwordHash))) {
      throw new AuthenticationError(INVALID_CURRENT_PASSWORD_MESSAGE, 'INVALID_CURRENT_PASSWORD');
    }

    if (newEmail === user.email.trim().toLowerCase()) {
      throw new ValidationError(SAME_EMAIL_MESSAGE);
    }

    // Bounds what any one inbox can be sent through this flow, codes or notices.
    await RateLimiter.check({
      prefix: 'email_change_target',
      identifier: newEmail,
      identifierLimit: 3,
      windowSeconds: RATE_WINDOW_SECONDS,
    });

    const key = pendingKey(userId);
    await redis.del(key);
    // A new code starts with a fresh wrong-code budget; otherwise a buyer
    // locked out by the old code would see every new one invalidated on the
    // first confirm. Bounded by the request limits: 5 codes per window.
    await RateLimiter.reset('email_change_verify', userId);

    const existingAccount = await db.orm.public.User.where({ email: newEmail }).first();
    if (existingAccount) {
      const decoy = AuthService.hashValue(crypto.randomBytes(32).toString('hex'));
      await this.storePending(key, { codeHash: decoy, newEmail });
      await deliverRequestEmail(() => sendExistingAccountNoticeEmail(newEmail));
      return;
    }

    const code = mockOtp() || AuthService.generateOTP();
    await this.storePending(key, { codeHash: AuthService.hashValue(code), newEmail });
    await deliverRequestEmail(() => sendOTPEmail(newEmail, code, 'email-change'));
  }

  /**
   * Swaps the account e-mail when `code` matches the pending one, then tells
   * the previous address. The code is consumed before the swap, so it works
   * once; too many wrong codes drop it. Like a password change, it ends every
   * other session of the account and keeps the one `currentRefreshToken`
   * belongs to (`auth` "Credential changes end the account's other sessions").
   */
  static async confirmEmailChange(
    userId: string,
    code: string,
    currentRefreshToken?: string,
  ): Promise<{ email: string }> {
    const key = pendingKey(userId);

    try {
      await RateLimiter.check({
        prefix: 'email_change_verify',
        identifier: userId,
        identifierLimit: 4,
        windowSeconds: RATE_WINDOW_SECONDS,
        customMessage: TOO_MANY_WRONG_CODES_MESSAGE,
      });
    } catch (error) {
      await redis.del(key);
      throw error;
    }

    const pending = await this.readPending(key);
    if (!pending) throw otpExpiredError();

    if (!sameHash(AuthService.hashValue(code), pending.codeHash)) {
      throw otpInvalidError();
    }

    // Whoever deletes the entry owns the change: a concurrent confirmation
    // with the same code finds nothing left to delete.
    if ((await redis.del(key)) === 0) throw otpExpiredError();

    const previousEmail = await db.transaction(async (tx) => {
      const user = await tx.orm.public.User.where({ id: userId }).first();
      if (!user) throw new NotFoundError('Usuário não encontrado');

      const holder = await tx.orm.public.User.where({ email: pending.newEmail }).first();
      if (holder && holder.id !== userId) {
        throw new ConflictError(EMAIL_IN_USE_MESSAGE, 'EMAIL_IN_USE');
      }

      const previous = user.email;
      try {
        await tx.orm.public.User.where({ id: userId }).update({
          email: pending.newEmail,
          updatedAt: new Date(),
        });
      } catch (error) {
        // The holder check above is not atomic: the unique index is what
        // stops two changes to one address racing past it.
        if (isUniqueViolation(error, 'User_email_key')) {
          throw new ConflictError(EMAIL_IN_USE_MESSAGE, 'EMAIL_IN_USE');
        }
        throw error;
      }
      await AuthService.deleteOtherSessions(userId, currentRefreshToken, tx);
      return previous;
    });
    await revokeAccessTokensIssuedBefore(userId);

    await RateLimiter.reset('email_change_verify', userId);
    await this.notifyPreviousAddress(previousEmail, pending.newEmail);

    return { email: pending.newEmail };
  }

  private static async storePending(key: string, pending: PendingChange): Promise<void> {
    await redis.set(key, JSON.stringify(pending), 'EX', OTP_TTL_SECONDS);
  }

  /** The pending change, or null when there is none or the entry is unreadable (dropped then). */
  private static async readPending(key: string): Promise<PendingChange | null> {
    const raw = await redis.get(key);
    if (!raw) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const result = pendingChangeSchema.safeParse(parsed);
    if (!result.success) {
      await redis.del(key);
      return null;
    }
    return result.data;
  }

  /**
   * The change is already made: a failed notice is logged, not surfaced.
   * Anything but a delivery failure is a bug and surfaces.
   */
  private static async notifyPreviousAddress(previousEmail: string, newEmail: string): Promise<void> {
    try {
      await sendEmailChangedNoticeEmail(previousEmail, newEmail);
    } catch (error) {
      if (!(error instanceof ExternalServiceError)) throw error;
      logServerError('Profile', 'confirmEmailChange', error);
    }
  }
}
