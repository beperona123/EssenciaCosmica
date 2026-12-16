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

// Uniformiza falhas de envio entre OTP e aviso de conta existente para não revelar se o novo e-mail já tem conta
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

export class EmailChangeService {
  // Grava hash decoy e envia aviso quando newEmail já existe para manter resposta e etapa de código idênticas (anti-enumeração)
  static async requestEmailChange(
    userId: string,
    input: { currentPassword: string; newEmail: string },
    ip: string,
  ): Promise<void> {
    const newEmail = input.newEmail.trim().toLowerCase();

    // Checa rate limit antes da senha para limitar força bruta na senha atual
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

    if (authProviderOf(user.authProvider) === 'GOOGLE' || !user.passwordHash) {
      throw new AuthorizationError(NOT_ALLOWED_MESSAGE, 'EMAIL_CHANGE_NOT_ALLOWED');
    }

    // E-mail de admin recebe códigos de MFA e não pode ser trocado sem segundo fator
    if (user.role === 'ADMIN') {
      throw new AuthorizationError(ADMIN_NOT_ALLOWED_MESSAGE, 'EMAIL_CHANGE_NOT_ALLOWED');
    }

    if (!(await comparePassword(input.currentPassword, user.passwordHash))) {
      throw new AuthenticationError(INVALID_CURRENT_PASSWORD_MESSAGE, 'INVALID_CURRENT_PASSWORD');
    }

    if (newEmail === user.email.trim().toLowerCase()) {
      throw new ValidationError(SAME_EMAIL_MESSAGE);
    }

    // Limita envios para uma mesma caixa de destino (tanto códigos quanto avisos)
    await RateLimiter.check({
      prefix: 'email_change_target',
      identifier: newEmail,
      identifierLimit: 3,
      windowSeconds: RATE_WINDOW_SECONDS,
    });

    const key = pendingKey(userId);
    await redis.del(key);
    // Reseta tentativas de verificação ao emitir novo código para não invalidar imediatamente após bloqueio do código anterior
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

    // Consome atomicamente via DEL para impedir confirmação dupla concorrente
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
        // Índice único protege corrida caso outro usuário ocupe o e-mail após a leitura acima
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

  // A troca já commitou, então falhas de entrega do aviso são apenas logadas (outros erros seguem lançando)
  private static async notifyPreviousAddress(previousEmail: string, newEmail: string): Promise<void> {
    try {
      await sendEmailChangedNoticeEmail(previousEmail, newEmail);
    } catch (error) {
      if (!(error instanceof ExternalServiceError)) throw error;
      logServerError('Profile', 'confirmEmailChange', error);
    }
  }
}
