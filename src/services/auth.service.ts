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
import { signAccessToken, revokeAccessTokensIssuedBefore, JwtPayload, SessionRealm } from '@/lib/auth/jwt';
import { computeSessionExpiresAt } from '@/lib/auth/sessionConfig';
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

type DbClient = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

// Janela de tolerância para aceitar um refresh token recém-rotacionado em requisições paralelas
const REFRESH_GRACE_SECONDS = 30;
const REFRESH_GRACE_PREFIX = 'auth:refresh_grace:';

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

// Uniformiza falhas de envio no cadastro (OTP ou aviso de conta existente) para não revelar se o e-mail já tem conta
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

function decodeJwtOrNull(token: string): ReturnType<typeof decodeJwt> | null {
  try {
    return decodeJwt(token);
  } catch {
    return null;
  }
}

export const SESSION_USER_AGENT_MAX_LENGTH = 512;

export interface SessionMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export function normalizeUserAgent(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > SESSION_USER_AGENT_MAX_LENGTH
    ? trimmed.slice(0, SESSION_USER_AGENT_MAX_LENGTH)
    : trimmed;
}

export class AuthService {
  // Regra única de perfil completo (CPF, telefone e ao menos um endereço) usada em toda emissão de JWT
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

  // Grava hash aleatório impossível de acertar com o mesmo TTL do OTP para não revelar contas na etapa de verificação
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

    try {
      await RateLimiter.check({
        prefix: 'otp_verify',
        identifier: email,
        identifierLimit: 4,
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
      // Consome o OTP atomicamente via DEL para impedir emissão dupla em submits concorrentes
      if ((await redis.del(`otp:register:${emailHash}`)) === 0) throw otpExpiredError();

      const registerToken = crypto.randomBytes(32).toString('hex');
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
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

    // Todos os caminhos abaixo retornam sucesso idêntico para evitar enumeração de contas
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

    await redis.del(`otp:reset:${emailHash}`);

    const otp = mockOtp() || this.generateOTP();
    const otpHash = this.hashValue(otp);

    await redis.set(`otp:reset:${emailHash}`, otpHash, 'EX', OTP_TTL_SECONDS);

    await this.deliverResetEmail(() => sendOTPEmail(email, otp, 'password-reset'));
  }

  // Dispara aviso de login cross-provider em background (best-effort) sem afetar latência nem resposta; falha libera a janela do limiter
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

  // Absorve ExternalServiceError para e-mail conhecido não se diferenciar de e-mail inexistente (que não envia nada)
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
      // Consome o OTP atomicamente via DEL para impedir emissão dupla em submits concorrentes
      if ((await redis.del(`otp:reset:${emailHash}`)) === 0) throw otpExpiredError();

      const resetToken = crypto.randomBytes(32).toString('hex');
      await redis.set(`reset_token:${resetToken}`, email, 'EX', 1800);
      await RateLimiter.reset('reset_otp_verify', email);
      return { valid: true, resetToken };
    }

    return { valid: false };
  }

  static async resetPassword(newPassword: string, resetToken: string): Promise<void> {
    if (!resetToken) {
      throw resetNotAuthorizedError();
    }
    // GETDEL lê e consome atomicamente para que uso concorrente do mesmo token redefina a senha só uma vez
    const email = await redis.getdel(`reset_token:${resetToken}`);
    if (!email) {
      throw resetNotAuthorizedError();
    }

    const cleanEmail = email.trim().toLowerCase();
    const hashedPassword = await hashPassword(newPassword);

    const user = await db.orm.public.User.where({ email: cleanEmail }).first();
    if (user) {
      await db.transaction(async (tx) => {
        await tx.orm.public.User.where({ id: user.id }).update({ passwordHash: hashedPassword });
        // deleteOtherSessions usa deleteAndCount porque .delete() removeria apenas a primeira linha
        await this.deleteOtherSessions(user.id, undefined, tx);
      });
      await revokeAccessTokensIssuedBefore(user.id);
    }
  }

  static async register(
    data: { agreeToTerms: true; email: string; password: string; name: string; phone: string; cpf?: string; address: { cep: string; street: string; number: string; complement?: string; district: string; city: string; state: string } },
    registerToken: string,
    metadata?: SessionMetadata,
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

    // Valida CEP antes de consumir o registerToken para o cliente poder corrigir o endereço e retentar
    const cepMatch = await AddressService.assertMatchesCep(address);

    // Consome atomicamente via DEL para impedir cadastro duplicado em submits concorrentes
    if ((await redis.del(`register_token:${registerToken}`)) === 0) {
      throw registrationNotAuthorizedError();
    }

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
        ibge: cepMatch?.ibge ?? null,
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
        ipAddress: metadata?.ipAddress ?? null,
        userAgent: normalizeUserAgent(metadata?.userAgent),
        expiresAt: computeSessionExpiresAt(),
      });

      return { accessToken: token, rawRefreshToken: raw };
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }

  static async login(
    email: string,
    password: string,
    ip: string,
    options?: { allowAdmin?: boolean; userAgent?: string | null }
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

    await RateLimiter.reset('login', email);

    const issued = await this.issueSession(
      user,
      'storefront',
      { email: user.email, passwordHash: user.passwordHash },
      { ipAddress: ip, userAgent: options?.userAgent },
    );
    if (!issued) throw new AuthenticationError('Credenciais inválidas');
    return issued;
  }

  // Trava a linha de User (FOR UPDATE) e confirma que e-mail/senha não mudaram antes de gravar a Session, serializando com trocas de credencial
  private static async issueSession(
    user: { id: string; role: string; name?: string | null; authProvider: string; cpf?: string | null; phone?: string | null },
    realm: SessionRealm,
    checked: { email: string; passwordHash: string },
    metadata?: SessionMetadata,
  ): Promise<{ accessToken: string; refreshToken: string } | null> {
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

    const written = await db.transaction(async (tx) => {
      const lock = db.raw.sql`SELECT id FROM "User" WHERE id = ${user.id} AND email = ${checked.email} AND "passwordHash" = ${checked.passwordHash} FOR UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build();
      let unchanged = false;
      for await (const _row of tx.query(lock)) {
        unchanged = true;
      }
      if (!unchanged) return false;

      await tx.orm.public.Session.create({
        id: crypto.randomUUID(),
        userId: user.id,
        refreshTokenHash,
        ipAddress: metadata?.ipAddress ?? null,
        userAgent: normalizeUserAgent(metadata?.userAgent),
        expiresAt: computeSessionExpiresAt(),
      });
      return true;
    });

    return written ? { accessToken, refreshToken: rawRefreshToken } : null;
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

    // Envia antes de gravar no Redis para falha de e-mail não deixar um código válido sem ter sido entregue
    await sendOTPEmail(email, otp, 'admin-mfa');

    await redis.set(`otp:admin_mfa:${emailHash}`, otpHash, 'EX', OTP_TTL_SECONDS);
  }

  static async verifyAdminMFA(
    email: string,
    password: string,
    code: string,
    ip: string,
    userAgent?: string | null,
  ): Promise<{ accessToken: string, refreshToken: string }> {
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

    const consumed = await redis.del(`otp:admin_mfa:${emailHash}`);
    if (consumed === 0) {
      throw otpExpiredError();
    }
    // Zera todos os contadores de identificador do fluxo porque pedido e verificação contam tentativas bem-sucedidas
    await Promise.all([
      RateLimiter.reset('login', email),
      RateLimiter.reset('admin_login', email),
      RateLimiter.reset('admin_mfa_verify', email),
    ]);

    const issued = await this.issueSession(
      user,
      'admin',
      { email: user.email, passwordHash: user.passwordHash },
      { ipAddress: ip, userAgent },
    );
    if (!issued) throw new AuthenticationError('Credenciais inválidas ou acesso não autorizado');
    return issued;
  }

  /**
   * Rotaciona o refresh token com compare-and-swap sobre o hash atual para que apenas um refresh paralelo gire o token.
   * Chamadas concorrentes dentro de `REFRESH_GRACE_SECONDS` recebem apenas novo `accessToken`, preservando no navegador o refresh token do vencedor.
   */
  static async refreshSession(
    refreshTokenInput: string,
    realmOrIp: SessionRealm | string = 'storefront',
    maybeIp?: string,
    maybeUserAgent?: string | null,
  ): Promise<{ accessToken: string; refreshToken?: string; expiresAt: Date }> {
    let realm: SessionRealm = 'storefront';
    let ip: string | undefined = maybeIp;
    const normalizedUserAgent = normalizeUserAgent(maybeUserAgent);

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

    const sessionExpiresAt = new Date(session.expiresAt);
    if (new Date() > sessionExpiresAt) {
      await db.orm.public.Session.where({ id: session.id }).delete();
      throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'SESSION_EXPIRED');
    }

    // Estreita o tipo inferido de include('user') para os campos usados neste método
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

    if (isGrace) {
      // Relê a sessão após assinar porque o caminho de grace não tem compare-and-swap contra revogação concorrente
      const stillExists = await db.orm.public.Session.where({ id: session.id }).first();
      if (!stillExists) throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'INVALID_SESSION');
      return { accessToken: newAccessToken, expiresAt: sessionExpiresAt };
    }

    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const newRefreshTokenHash = this.hashValue(rawRefreshToken);

    // Grava grace antes do swap com NX para requisições imediatamente posteriores encontrarem a sessão sem estender a janela do vencedor
    await redis.set(graceKey, session.id, 'EX', REFRESH_GRACE_SECONDS, 'NX');

    // updateAndCount compila para UPDATE ... WHERE id AND hash (CAS real), evitando rotação dupla que update() por PK permitiria
    const rotatedCount = await db.orm.public.Session
      .where({ id: session.id, refreshTokenHash })
      .updateAndCount({
        refreshTokenHash: newRefreshTokenHash,
        ipAddress: ip ?? session.ipAddress,
        userAgent: normalizedUserAgent ?? session.userAgent ?? null,
      });

    // 0 linhas: rotação concorrente (segue no grace) ou sessão revogada no meio (recusa)
    if (rotatedCount === 0) {
      const stillExists = await db.orm.public.Session.where({ id: session.id }).first();
      if (!stillExists) throw new AuthorizationError(SESSION_ENDED_MESSAGE, 'INVALID_SESSION');
      return { accessToken: newAccessToken, expiresAt: sessionExpiresAt };
    }

    return { accessToken: newAccessToken, refreshToken: rawRefreshToken, expiresAt: sessionExpiresAt };
  }

  /**
   * Reemite apenas o access token com o `isProfileComplete` atual sem rotacionar o refresh token.
   * Revalida a sessão após assinar e retorna `null` se ela já foi encerrada por troca de credencial.
   */
  static async reissueAccessToken(userId: string, refreshToken: string | undefined): Promise<string | null> {
    if (!refreshToken) return null;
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
    const accessToken = await signAccessToken(jwtPayload);

    const sessionId = await this.sessionIdOf(refreshToken, db);
    const session = sessionId ? await db.orm.public.Session.where({ id: sessionId, userId }).first() : null;
    return session ? accessToken : null;
  }

  static async logout(accessToken?: string, refreshToken?: string): Promise<void> {
    // Executa blocklist e revogação em paralelo com allSettled para falha em um não pular o outro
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

  // Remove as demais sessões (inclusive via grace key); o chamador deve chamar revokeAccessTokensIssuedBefore só após o commit
  static async deleteOtherSessions(
    userId: string,
    keepRefreshToken: string | undefined,
    client: DbClient = db,
  ): Promise<void> {
    const keepId = keepRefreshToken ? await this.sessionIdOf(keepRefreshToken, client) : null;
    const sessions = client.orm.public.Session.where({ userId });
    await (keepId ? sessions.where((s) => s.id.neq(keepId)) : sessions).deleteAndCount();
  }

  private static async sessionIdOf(refreshToken: string, client: DbClient): Promise<string | null> {
    const refreshTokenHash = this.hashValue(refreshToken);
    const session = await client.orm.public.Session.where({ refreshTokenHash }).first();
    if (session) return session.id;
    return redis.get(`${REFRESH_GRACE_PREFIX}${refreshTokenHash}`);
  }

  static async googleLoginOrRegister(
    email: string,
    name: string,
    metadata?: SessionMetadata,
  ): Promise<{ accessToken: string, refreshToken: string, isNewUser: boolean, isProfileComplete: boolean }> {
    email = email.trim().toLowerCase();
    let isNewUser = false;

    // Dispara avisos só após o rollback da transação para não segurar conexão do banco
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
        ipAddress: metadata?.ipAddress ?? null,
        userAgent: normalizeUserAgent(metadata?.userAgent),
        expiresAt: computeSessionExpiresAt(),
      });

      return { accessToken: token, rawRefreshToken: raw, isProfileComplete: profileComplete };
    }).catch(async (error: unknown) => {
      await refusal.notice?.();
      throw error;
    });

    return { accessToken, refreshToken: rawRefreshToken, isNewUser, isProfileComplete };
  }
}
