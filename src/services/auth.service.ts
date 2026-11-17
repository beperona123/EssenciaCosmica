import { redis } from '@/lib/redis';
import { mockOtp } from '@/lib/env';
import crypto from 'crypto';
import {
  sendOTPEmail,
  sendGoogleAccountNoticeEmail,
  sendExistingAccountNoticeEmail,
  sendPasswordAccountGoogleAttemptNoticeEmail,
  sendAdminStorefrontAttemptAlertEmail,
} from './email.service';
import { NoticeLimiter, type NoticeKind } from '@/lib/noticeLimiter';
import { hashPassword, comparePassword } from '@/lib/auth/password';
import { signAccessToken, JwtPayload, SessionRealm } from '@/lib/auth/jwt';
import { decodeJwt } from 'jose';
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  ExternalServiceError,
  InfrastructureError,
  NotFoundError,
  logServerError,
} from '@/lib/errors';
import { logError } from '@/lib/log';

import { db } from '@/prisma/db';

import { RateLimiter } from '@/lib/rateLimiter';
import { OTP_TTL_SECONDS } from './otpConfig';
import { AddressService } from '@/services/address.service';
import { authProviderOf } from '@/lib/auth/authProvider';
import { termsAcceptanceRecord } from '@/lib/legal/termsVersion';
import { normalizeCpf } from '@/lib/cpf';

/** How long a just-rotated refresh token is still honoured (design D4). */
const REFRESH_GRACE_SECONDS = 30;
const REFRESH_GRACE_PREFIX = 'auth:refresh_grace:';

// pt-BR copy for the auth failures clients branch on by `code`
// (auth "Auth failures carry distinct codes and pt-BR copy").
const OTP_EXPIRED_MESSAGE = 'Seu código expirou. Solicite um novo.';
const OTP_INVALID_MESSAGE = 'Código incorreto. Confira e tente novamente.';
const REGISTRATION_NOT_AUTHORIZED_MESSAGE = 'Sua verificação de e-mail expirou. Recomece o cadastro.';
const RESET_NOT_AUTHORIZED_MESSAGE = 'Sua verificação expirou. Solicite um novo código para redefinir a senha.';
const SESSION_ENDED_MESSAGE = 'Sua sessão expirou. Faça login novamente.';
const EMAIL_DELIVERY_FAILED_MESSAGE = 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.';

export function otpExpiredError(): AuthenticationError {
  return new AuthenticationError(OTP_EXPIRED_MESSAGE, 'OTP_EXPIRED');
}

export function otpInvalidError(): AuthenticationError {
  return new AuthenticationError(OTP_INVALID_MESSAGE, 'OTP_INVALID');
}

export function registrationNotAuthorizedError(): AuthorizationError {
  return new AuthorizationError(REGISTRATION_NOT_AUTHORIZED_MESSAGE, 'REGISTRATION_NOT_AUTHORIZED');
}

export function resetNotAuthorizedError(): AuthorizationError {
  return new AuthorizationError(RESET_NOT_AUTHORIZED_MESSAGE, 'RESET_NOT_AUTHORIZED');
}

/**
 * Sends a registration-flow email so that a failure looks the same whichever
 * email it was — the code for a new address, or a notice for an existing
 * account — and can't reveal the account (`user-safe-error-messages` D4).
 * The subject and provider detail stay in the logged message.
 */
async function deliverRegistrationEmail(send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    logError('auth.service', `Registration email not delivered: ${detail}`, cause);
    throw new ExternalServiceError(`Registration email not delivered: ${detail}`, {
      code: 'EMAIL_DELIVERY_FAILED',
      userMessage: EMAIL_DELIVERY_FAILED_MESSAGE,
      cause,
    });
  }
}

/** A malformed token can't be used anyway, so it has nothing to blocklist. */
function decodeJwtOrNull(token: string): ReturnType<typeof decodeJwt> | null {
  try {
    return decodeJwt(token);
  } catch {
    return null;
  }
}

export class AuthService {
  /**
   * Shared "profile complete" definition: cpf, phone, AND at least one Address
   * row. Used everywhere an access token is issued so the rule can't drift
   * between call sites (see openspec/changes/enforce-profile-completeness).
   */
  static async isProfileComplete(user: { id: string; cpf?: string | null; phone?: string | null }): Promise<boolean> {
    if (!user.cpf || !user.phone) return false;
    const address = await db.orm.public.Address.where({ userId: user.id }).first();
    return !!address;
  }

  static generateOTP(): string {
    return crypto.randomInt(100000, 999999).toString();
  }

  static hashValue(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  /**
   * Stores, where a real code would go and with the same TTL, the hash of a
   * random value no code can match. A path that emails no code (existing
   * account at sign-up; unknown or Google email at reset) then verifies
   * exactly like one that did — `OTP_INVALID` while it lives, `OTP_EXPIRED`
   * after — so verification can't reveal the account either (auth
   * "Verification does not reveal the account").
   */
  private static async storeDecoyCode(key: string): Promise<void> {
    await redis.del(key);
    await redis.set(key, this.hashValue(crypto.randomBytes(32).toString('hex')), 'EX', OTP_TTL_SECONDS);
  }

  static async requestRegisterOTP(email: string, ip: string): Promise<void> {
    email = email.trim().toLowerCase();
    await RateLimiter.check({
      prefix: 'otp_request',
      ip,
      identifier: email,
      ipLimit: 10,
      identifierLimit: 3,
      windowSeconds: 900
    });

    const existingUser = await db.orm.public.User.where({ email }).first();
    if (existingUser) {
      await this.storeDecoyCode(`otp:register:${this.hashValue(email)}`);
      await deliverRegistrationEmail(() =>
        authProviderOf(existingUser.authProvider) === 'GOOGLE'
          ? sendGoogleAccountNoticeEmail(email)
          : sendExistingAccountNoticeEmail(email),
      );
      return;
    }

    const emailHash = this.hashValue(email);

    // Delete any stale OTP before setting a new one
    await redis.del(`otp:register:${emailHash}`);

    const otp = mockOtp() || this.generateOTP();
    const otpHash = this.hashValue(otp);

    await redis.set(`otp:register:${emailHash}`, otpHash, 'EX', OTP_TTL_SECONDS);

    await deliverRegistrationEmail(() => sendOTPEmail(email, otp, 'register'));
  }

  static async requestOTP(email: string, ip: string): Promise<void> {
    return this.requestRegisterOTP(email, ip);
  }

  static async verifyRegisterOTP(email: string, code: string): Promise<{ valid: boolean, registerToken?: string }> {
    email = email.trim().toLowerCase();
    const emailHash = this.hashValue(email);

    // Rate limit failed OTP verification attempts (max 5 attempts before lock out)
    try {
      await RateLimiter.check({
        prefix: 'otp_verify',
        identifier: email,
        identifierLimit: 4, // 5th attempt will throw RateLimitError
        windowSeconds: 900,
        customMessage: 'Muitas tentativas incorretas. O código foi invalidado.'
      });
    } catch (err) {
      await redis.del(`otp:register:${emailHash}`);
      throw err;
    }

    const storedHash = await redis.get(`otp:register:${emailHash}`);

    if (!storedHash) {
      throw otpExpiredError();
    }

    const codeHash = this.hashValue(code);
    if (storedHash === codeHash) {
      // Delete OTP immediately upon successful verification so it cannot be reused
      await redis.del(`otp:register:${emailHash}`);

      const registerToken = crypto.randomBytes(32).toString('hex');
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800); // 30 min
      await RateLimiter.reset('otp_verify', email);
      return { valid: true, registerToken };
    }

    return { valid: false };
  }

  static async verifyOTP(email: string, code: string): Promise<{ valid: boolean, registerToken?: string }> {
    return this.verifyRegisterOTP(email, code);
  }

  static async requestPasswordReset(email: string, ip: string): Promise<void> {
    email = email.trim().toLowerCase();
    await RateLimiter.check({
      prefix: 'reset_otp_request',
      ip,
      identifier: email,
      ipLimit: 5,
      identifierLimit: 3,
      windowSeconds: 900
    });

    // Every outcome below answers the same success, so the response never
    // tells whether the email has an account (auth "Password recovery
    // without account disclosure").
    const user = await db.orm.public.User.first({ email });
    if (!user) {
      await this.storeDecoyCode(`otp:reset:${this.hashValue(email)}`);
      return;
    }

    const provider = authProviderOf(user.authProvider);
    if (provider === 'GOOGLE') {
      await this.storeDecoyCode(`otp:reset:${this.hashValue(email)}`);
      await this.deliverResetEmail(() => sendGoogleAccountNoticeEmail(email));
      return;
    }
    if (provider !== 'LOCAL') {
      await this.storeDecoyCode(`otp:reset:${this.hashValue(email)}`);
      return;
    }

    const emailHash = this.hashValue(email);

    // Delete any stale reset OTP before setting a new one
    await redis.del(`otp:reset:${emailHash}`);

    const otp = mockOtp() || this.generateOTP();
    const otpHash = this.hashValue(otp);

    await redis.set(`otp:reset:${emailHash}`, otpHash, 'EX', OTP_TTL_SECONDS);

    await this.deliverResetEmail(() => sendOTPEmail(email, otp, 'password-reset'));
  }

  /**
   * Best-effort, rate-limited notice about a wrong-method sign-in
   * (`cross-provider-login-notices`). Whatever goes wrong here (limiter, delivery)
   * is logged and never changes the auth response. Runs in the background so
   * the response time doesn't depend on Redis or the mail provider. A failed
   * send frees the hourly slot so the next attempt can retry.
   */
  private static sendLoginNotice(kind: NoticeKind, email: string, send: () => Promise<unknown>): void {
    void (async () => {
      try {
        if (!(await NoticeLimiter.shouldSend(kind, email))) return;
        try {
          await send();
        } catch (error) {
          await NoticeLimiter.release(kind, email).catch(() => undefined);
          throw error;
        }
      } catch (error) {
        logServerError('Auth', `loginNotice ${kind}`, error);
      }
    })();
  }

  private static alertAdminOfStorefrontAttempt(email: string, method: 'senha' | 'Google'): void {
    this.sendLoginNotice('admin_account_storefront_attempt', email, () =>
      sendAdminStorefrontAttemptAlertEmail(email, method, new Date()),
    );
  }

  /**
   * An unknown email sends nothing and can't fail, so a failed send for a
   * known one is logged and swallowed rather than told apart
   * (`user-safe-error-messages` D4). The screen offers "Gerar novamente".
   * Only delivery failures: anything else is a bug and surfaces.
   */
  private static async deliverResetEmail(send: () => Promise<unknown>): Promise<void> {
    try {
      await send();
    } catch (error) {
      if (!(error instanceof ExternalServiceError)) throw error;
      logServerError('Auth', 'requestPasswordReset', error);
    }
  }

  static async verifyPasswordResetOTP(email: string, code: string): Promise<{ valid: boolean, resetToken?: string }> {
    email = email.trim().toLowerCase();
    const emailHash = this.hashValue(email);

    try {
      await RateLimiter.check({
        prefix: 'reset_otp_verify',
        identifier: email,
        identifierLimit: 4,
        windowSeconds: 900,
        customMessage: 'Muitas tentativas incorretas. O código foi invalidado.'
      });
    } catch (err) {
      await redis.del(`otp:reset:${emailHash}`);
      throw err;
    }

    const storedHash = await redis.get(`otp:reset:${emailHash}`);

    if (!storedHash) {
      throw otpExpiredError();
    }

    const codeHash = this.hashValue(code);
    if (storedHash === codeHash) {
      // Delete reset OTP immediately upon successful verification so it cannot be reused
      await redis.del(`otp:reset:${emailHash}`);

      const resetToken = crypto.randomBytes(32).toString('hex');
      await redis.set(`reset_token:${resetToken}`, email, 'EX', 1800); // 30 min
      await RateLimiter.reset('reset_otp_verify', email);
      return { valid: true, resetToken };
    }

    return { valid: false };
  }

  static async resetPassword(newPassword: string, resetToken: string): Promise<void> {
    if (!resetToken) {
      throw resetNotAuthorizedError();
    }
    const email = await redis.get(`reset_token:${resetToken}`);
    if (!email) {
      throw resetNotAuthorizedError();
    }

    const cleanEmail = email.trim().toLowerCase();
    const hashedPassword = await hashPassword(newPassword);

    const user = await db.orm.public.User.where({ email: cleanEmail }).first();
    if (user) {
      await db.orm.public.User.where({ id: user.id }).update({ passwordHash: hashedPassword });
      await db.orm.public.Session.where({ userId: user.id }).delete();
    }

    await redis.del(`reset_token:${resetToken}`);
  }

  static async register(
    data: { agreeToTerms: true; email: string; password: string; name: string; phone: string; cpf?: string; address: { cep: string; street: string; number: string; complement?: string; district: string; city: string; state: string } },
    registerToken: string
  ): Promise<{ accessToken: string, refreshToken: string }> {
    data.email = data.email.trim().toLowerCase();
    const { email, password, name, phone, address, cpf } = data;
    if (!registerToken) {
      throw registrationNotAuthorizedError();
    }
    const tokenEmail = await redis.get(`register_token:${registerToken}`);
    if (!tokenEmail || tokenEmail.trim().toLowerCase() !== email) {
      throw registrationNotAuthorizedError();
    }

    // Before the token is consumed, so a buyer who fixes the address can retry.
    await AddressService.assertMatchesCep(address);

    await redis.del(`register_token:${registerToken}`);

    const existingUser = await db.orm.public.User.where({ email }).first();
    if (existingUser) {
      throw new ConflictError('Você já possui uma conta registrada fora dos serviços Google.', 'OAUTH_CONFLICT');
    }

    const hashedPassword = await hashPassword(password);

    const { accessToken, rawRefreshToken } = await db.transaction(async (tx) => {
      const user = await tx.orm.public.User.create({
        id: crypto.randomUUID(),
        email,
        passwordHash: hashedPassword,
        name,
        phone,
        updatedAt: new Date(),
        ...termsAcceptanceRecord(),
        ...(cpf && { cpf: normalizeCpf(cpf) }),
      });

      await tx.orm.public.Address.create({
        id: crypto.randomUUID(),
        userId: user.id,
        cep: address.cep,
        street: address.street,
        number: address.number,
        complement: address.complement,
        district: address.district,
        city: address.city,
        state: address.state,
        isMain: true,
      });

      const jwtPayload: JwtPayload = {
        userId: user.id,
        role: user.role,
        firstName: user.name ? user.name.split(' ')[0] : 'User',
        authProvider: user.authProvider,
        isProfileComplete: !!(user.cpf && user.phone),
      };
      const token = await signAccessToken(jwtPayload);
      const raw = crypto.randomBytes(32).toString('hex');
      const refreshTokenHash = this.hashValue(raw);

      await tx.orm.public.Session.create({
        id: crypto.randomUUID(),
        userId: user.id,
        refreshTokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      });

      return { accessToken: token, rawRefreshToken: raw };
    });

    // Note: expired session cleanup is handled by a scheduled background job.

    return { accessToken, refreshToken: rawRefreshToken };
  }

  static async login(
    email: string,
    password: string,
    ip: string,
    options?: { allowAdmin?: boolean }
  ): Promise<{ accessToken: string, refreshToken: string }> {
    email = email.trim().toLowerCase();
    await RateLimiter.check({
      prefix: 'login',
      ip,
      identifier: email,
      ipLimit: 15,
      identifierLimit: 5,
      windowSeconds: 900
    });

    const user = await db.orm.public.User.where({ email }).first();
    const provider = authProviderOf(user?.authProvider);
    const isAdmin = user?.role === 'ADMIN';

    if (user && provider === 'GOOGLE' && user.role === 'CUSTOMER') {
      this.sendLoginNotice('google_account_password_attempt', email, () => sendGoogleAccountNoticeEmail(email));
    } else if (isAdmin && !options?.allowAdmin) {
      this.alertAdminOfStorefrontAttempt(email, 'senha');
    }

    if (
      !user ||
      !user.passwordHash ||
      provider !== 'LOCAL' ||
      (isAdmin && !options?.allowAdmin) ||
      (!isAdmin && user.role !== 'CUSTOMER')
    ) {
      throw new AuthenticationError('Credenciais inválidas');
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      throw new AuthenticationError('Credenciais inválidas');
    }

    await RateLimiter.reset('login', email, ip);

    return this.issueSession(user, 'storefront');
  }

  private static async issueSession(
    user: { id: string; role: string; name?: string | null; authProvider: string; cpf?: string | null; phone?: string | null },
    realm: SessionRealm,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const isProfileComplete = await this.isProfileComplete(user);
    const provider = authProviderOf(user.authProvider) ?? user.authProvider;

    const jwtPayload: JwtPayload = {
      userId: user.id,
      role: user.role,
      firstName: user.name ? user.name.split(' ')[0] : 'User',
      authProvider: provider,
      isProfileComplete,
    };
    const accessToken = await signAccessToken(jwtPayload, realm);
    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = this.hashValue(rawRefreshToken);

    await db.orm.public.Session.create({
      id: crypto.randomUUID(),
      userId: user.id,
      refreshTokenHash,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }

  static async requestAdminMFA(email: string, password: string, ip: string): Promise<void> {
    email = email.trim().toLowerCase();
    await RateLimiter.check({
      prefix: 'admin_login',
      ip,
      identifier: email,
      ipLimit: 10,
      identifierLimit: 5,
      windowSeconds: 900
    });

    const user = await db.orm.public.User.where({ email }).first();
    const provider = authProviderOf(user?.authProvider);
    if (!user || !user.passwordHash || provider !== 'LOCAL' || user.role !== 'ADMIN') {
      throw new AuthenticationError('Credenciais inválidas ou acesso não autorizado');
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      throw new AuthenticationError('Credenciais inválidas ou acesso não autorizado');
    }

    const emailHash = this.hashValue(email);
    await redis.del(`otp:admin_mfa:${emailHash}`);

    const otp = mockOtp() || this.generateOTP();
    const otpHash = this.hashValue(otp);

    // Send before storing: a failed send must not leave a valid, never-shown code active.
    await sendOTPEmail(email, otp, 'admin-mfa');

    await redis.set(`otp:admin_mfa:${emailHash}`, otpHash, 'EX', OTP_TTL_SECONDS);
  }

  static async verifyAdminMFA(email: string, password: string, code: string, ip: string): Promise<{ accessToken: string, refreshToken: string }> {
    email = email.trim().toLowerCase();
    const emailHash = this.hashValue(email);

    try {
      await RateLimiter.check({
        prefix: 'admin_mfa_verify',
        identifier: email,
        identifierLimit: 4,
        windowSeconds: 900,
        customMessage: 'Muitas tentativas incorretas. O código foi invalidado.'
      });
    } catch (err) {
      await redis.del(`otp:admin_mfa:${emailHash}`);
      throw err;
    }

    const storedHash = await redis.get(`otp:admin_mfa:${emailHash}`);
    if (!storedHash) {
      throw otpExpiredError();
    }

    const codeHash = this.hashValue(code);
    if (storedHash !== codeHash) {
      throw otpInvalidError();
    }

    const user = await db.orm.public.User.where({ email }).first();
    const provider = authProviderOf(user?.authProvider);
    if (!user || !user.passwordHash || provider !== 'LOCAL' || user.role !== 'ADMIN') {
      throw new AuthenticationError('Credenciais inválidas ou acesso não autorizado');
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      throw new AuthenticationError('Credenciais inválidas ou acesso não autorizado');
    }

    await redis.del(`otp:admin_mfa:${emailHash}`);
    await RateLimiter.reset('login', email, ip);

    return this.issueSession(user, 'admin');
  }

  /**
   * Exchanges a refresh token for a fresh access token, rotating the refresh
   * token (`session-state-consistency` D4). Rotation is a compare-and-swap on
   * the presented hash, so of several parallel refreshes with one token exactly
   * one rotates. The others — and any refresh presenting a token rotated away
   * no more than `REFRESH_GRACE_SECONDS` ago — get an access token only, no
   * `refreshToken`, so the browser keeps the token the winner issued.
   */
  static async refreshSession(
    refreshTokenInput: string,
    realmOrIp: SessionRealm | string = 'storefront',
    maybeIp?: string
  ): Promise<{ accessToken: string, refreshToken?: string }> {
    let realm: SessionRealm = 'storefront';
    let ip: string | undefined = maybeIp;

    if (realmOrIp === 'admin' || realmOrIp === 'storefront') {
      realm = realmOrIp;
    } else if (typeof realmOrIp === 'string') {
      ip = realmOrIp;
    }

    const refreshTokenHash = this.hashValue(refreshTokenInput);
    const graceKey = `${REFRESH_GRACE_PREFIX}${refreshTokenHash}`;

    let isGrace = false;
    let session = await db.orm.public.Session
      .where({ refreshTokenHash })
      .include('user')
      .first();

    if (!session) {
      const graceSessionId = await redis.get(graceKey);
      if (graceSessionId) {
        session = await db.orm.public.Session
          .where({ id: graceSessionId })
          .include('user')
          .first();
        isGrace = true;
      }
    }

    if (!session || !session.user) {
      throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'INVALID_SESSION');
    }

    if (new Date() > new Date(session.expiresAt)) {
      await db.orm.public.Session.where({ id: session.id }).delete();
      throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'SESSION_EXPIRED');
    }

    // `session.include('user')`'s relation type is weaker than a direct
    // `db.orm.public.User` query's inferred type (see the sibling flow in
    // `login()` above) — narrowed here to the fields this function actually reads.
    const user = session.user as {
      id: string;
      role: string;
      name: string | null;
      authProvider: string;
      cpf?: string | null;
      phone?: string | null;
    };

    if (realm === 'storefront' && user.role === 'ADMIN') {
      throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'INVALID_SESSION');
    }
    if (realm === 'admin' && user.role !== 'ADMIN') {
      throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'INVALID_SESSION');
    }

    const isProfileComplete = await this.isProfileComplete(user);
    const jwtPayload: JwtPayload = {
      userId: session.userId,
      role: user.role,
      firstName: user.name ? user.name.split(' ')[0] : 'User',
      authProvider: user.authProvider,
      isProfileComplete,
    };
    const newAccessToken = await signAccessToken(jwtPayload, realm);

    if (isGrace) return { accessToken: newAccessToken };

    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const newRefreshTokenHash = this.hashValue(rawRefreshToken);

    // Written before the swap so a request presenting this token right after the
    // rotation always finds it; harmless if the swap below loses. `NX`: a losing
    // concurrent refresh must not stretch the window the winner opened.
    await redis.set(graceKey, session.id, 'EX', REFRESH_GRACE_SECONDS, 'NX');

    // `updateAndCount` compiles to a single `UPDATE ... WHERE id AND hash`, which
    // Postgres re-checks after taking the row lock — a real compare-and-swap.
    // (`update()` would select the row's identity first and then update by
    // primary key alone, letting two concurrent refreshes both rotate.)
    const rotatedCount = await db.orm.public.Session
      .where({ id: session.id, refreshTokenHash })
      .updateAndCount({
        refreshTokenHash: newRefreshTokenHash,
        ipAddress: ip ?? session.ipAddress,
      });

    // 0 rows: either a concurrent refresh already rotated this token (take the
    // grace path) or the session was revoked meanwhile (logout) — refuse that (D7).
    if (rotatedCount === 0) {
      const stillExists = await db.orm.public.Session.where({ id: session.id }).first();
      if (!stillExists) throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'INVALID_SESSION');
      return { accessToken: newAccessToken };
    }

    return { accessToken: newAccessToken, refreshToken: rawRefreshToken };
  }

  /**
   * Mints a fresh access token carrying the current isProfileComplete value —
   * used after `completeProfileAction` persists cpf/phone/address, so the
   * `/carrinho` edge gate (which reads the JWT only) doesn't bounce the buyer
   * back on their next request within the old token's 15-minute window. Does
   * not touch the refresh token or the Session row (D4): this is a claim
   * update on an already-valid session, not a re-authentication.
   */
  static async reissueAccessToken(userId: string): Promise<string> {
    const user = await db.orm.public.User.where({ id: userId }).first();
    if (!user) throw new NotFoundError('Usuário não encontrado');
    if (user.role === 'ADMIN' || user.role !== 'CUSTOMER') {
      throw new AuthorizationError('Acesso não autorizado', 'NOT_AUTHORIZED');
    }

    const provider = authProviderOf(user.authProvider) ?? user.authProvider;
    const jwtPayload: JwtPayload = {
      userId: user.id,
      role: user.role,
      firstName: user.name ? user.name.split(' ')[0] : 'User',
      authProvider: provider,
      isProfileComplete: await this.isProfileComplete(user),
    };
    return signAccessToken(jwtPayload);
  }

  /**
   * Blocklists the access token and revokes the refresh session
   * (`session-state-consistency` D7): the `Session` row the refresh token
   * belongs to (or, for a token rotated within the grace window, the session
   * its grace key points at) is deleted along with that grace key, so neither
   * a later nor an in-flight refresh can bring the session back.
   */
  static async logout(accessToken?: string, refreshToken?: string): Promise<void> {
    // Independent steps, both always attempted: a Redis failure on the
    // blocklist must not skip revoking the session, and vice versa. A failure
    // still surfaces (the route clears the cookies regardless).
    const results = await Promise.allSettled([
      this.blocklistAccessToken(accessToken),
      this.revokeRefreshSession(refreshToken),
    ]);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failure) {
      const cause = failure.reason instanceof Error ? failure.reason.message : String(failure.reason);
      throw new InfrastructureError(`Falha ao encerrar a sessão: ${cause}`);
    }
  }

  private static async blocklistAccessToken(accessToken?: string): Promise<void> {
    if (!accessToken) return;
    const payload = decodeJwtOrNull(accessToken);
    if (!payload?.jti || !payload.exp) return;
    const expiresInSeconds = payload.exp - Math.floor(Date.now() / 1000);
    if (expiresInSeconds > 0) {
      await redis.set(`blocklist:jti:${payload.jti}`, 'blocked', 'EX', expiresInSeconds);
    }
  }

  /** Deletes the session the refresh token belongs to (via its grace key if just rotated). */
  private static async revokeRefreshSession(refreshToken?: string): Promise<void> {
    if (!refreshToken) return;
    const refreshTokenHash = this.hashValue(refreshToken);
    const graceKey = `${REFRESH_GRACE_PREFIX}${refreshTokenHash}`;
    const deleted = await db.orm.public.Session.where({ refreshTokenHash }).deleteAndCount();
    if (deleted === 0) {
      const graceSessionId = await redis.get(graceKey);
      if (graceSessionId) {
        await db.orm.public.Session.where({ id: graceSessionId }).deleteAndCount();
      }
    }
    await redis.del(graceKey);
  }

  static async googleLoginOrRegister(email: string, name: string): Promise<{ accessToken: string, refreshToken: string, isNewUser: boolean, isProfileComplete: boolean }> {
    email = email.trim().toLowerCase();
    let isNewUser = false;

    // Notices go out after the transaction rolls back, never while it holds a connection.
    const refusal: { notice?: () => void } = {};

    const { accessToken, rawRefreshToken, isProfileComplete } = await db.transaction(async (tx) => {
      let user = await tx.orm.public.User.where({ email }).first();

      if (user) {
        if (user.role === 'ADMIN') {
          logError('AuthService', `Google sign-in refused for admin user id ${user.id}`);
          refusal.notice = () => this.alertAdminOfStorefrontAttempt(email, 'Google');
          throw new AuthenticationError('Acesso não permitido', 'GOOGLE_AUTH_FAILED');
        }

        const provider = authProviderOf(user.authProvider);
        if (provider === 'LOCAL') {
          refusal.notice = () =>
            this.sendLoginNotice('password_account_google_attempt', email, () =>
              sendPasswordAccountGoogleAttemptNoticeEmail(email),
            );
          throw new ConflictError('Este e-mail já está em uso por uma conta local. Faça login com sua senha.', 'OAUTH_CONFLICT');
        }

        if (provider !== 'GOOGLE' || user.role !== 'CUSTOMER') {
          logError('AuthService', `Google sign-in refused for user id ${user.id} with provider ${user.authProvider} and role ${user.role}`);
          throw new AuthenticationError('Acesso não permitido', 'GOOGLE_AUTH_FAILED');
        }
      } else {
        user = await tx.orm.public.User.create({
          id: crypto.randomUUID(),
          email,
          name,
          role: 'CUSTOMER',
          authProvider: 'GOOGLE',
          updatedAt: new Date(),
        });
        isNewUser = true;
      }

      const profileComplete = await this.isProfileComplete(user);

      const jwtPayload: JwtPayload = {
        userId: user.id,
        role: user.role,
        firstName: user.name ? user.name.split(' ')[0] : 'User',
        authProvider: 'GOOGLE',
        isProfileComplete: profileComplete,
      };
      const token = await signAccessToken(jwtPayload);
      const raw = crypto.randomBytes(32).toString('hex');
      const refreshTokenHash = this.hashValue(raw);

      await tx.orm.public.Session.create({
        id: crypto.randomUUID(),
        userId: user.id,
        refreshTokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      });

      return { accessToken: token, rawRefreshToken: raw, isProfileComplete: profileComplete };
    }).catch(async (error: unknown) => {
      await refusal.notice?.();
      throw error;
    });

    // Note: expired session cleanup is handled by a scheduled background job.

    return { accessToken, refreshToken: rawRefreshToken, isNewUser, isProfileComplete };
  }
}
