import { redis } from '@/lib/redis';
import crypto from 'crypto';
import { PrismaClient, Role } from '@prisma/client';
import { sendOTPEmail } from './email.service';
import { hashPassword, comparePassword } from '@/lib/auth/password';
import { signAccessToken, verifyAccessToken } from '@/lib/auth/jwt';
import { decodeJwt } from 'jose';
import { RateLimitError, AuthenticationError, AuthorizationError, ConflictError } from '@/lib/errors';

import { prisma } from '@/lib/prisma';

import { RateLimiter } from '@/lib/rate-limiter';

export class AuthService {
  static generateOTP(): string {
    return crypto.randomInt(100000, 999999).toString();
  }

  static hashValue(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  static async requestOTP(email: string, ip: string): Promise<void> {
    await RateLimiter.check({
      prefix: 'otp_request',
      ip,
      identifier: email,
      ipLimit: 10,
      identifierLimit: 3,
      windowSeconds: 900
    });

    const otp = process.env.MOCK_OTP || this.generateOTP();
    const emailHash = this.hashValue(email);
    const otpHash = this.hashValue(otp);

    await redis.set(`otp:register:${emailHash}`, otpHash, 'EX', 900); // 15 min

    await sendOTPEmail(email, otp);
  }

  static async verifyOTP(email: string, code: string): Promise<{ valid: boolean, registerToken?: string }> {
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
      throw new AuthenticationError('OTP_EXPIRED');
    }

    const codeHash = this.hashValue(code);
    if (storedHash === codeHash) {
      const registerToken = crypto.randomBytes(32).toString('hex');
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800); // 30 min
      await RateLimiter.reset('otp_verify', email);
      return { valid: true, registerToken };
    }

    return { valid: false };
  }

  static async requestPasswordReset(email: string, ip: string): Promise<void> {
    await RateLimiter.check({
      prefix: 'reset_otp_request',
      ip,
      identifier: email,
      ipLimit: 5,
      identifierLimit: 3,
      windowSeconds: 900
    });

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new AuthenticationError('E-mail não encontrado no sistema.');
    }

    const otp = process.env.MOCK_OTP || this.generateOTP();
    const emailHash = this.hashValue(email);
    const otpHash = this.hashValue(otp);

    await redis.set(`otp:reset:${emailHash}`, otpHash, 'EX', 900); // 15 min

    await sendOTPEmail(email, otp);
  }

  static async verifyPasswordResetOTP(email: string, code: string): Promise<{ valid: boolean, resetToken?: string }> {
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
      throw new AuthenticationError('OTP_EXPIRED');
    }

    const codeHash = this.hashValue(code);
    if (storedHash === codeHash) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      await redis.set(`reset_token:${resetToken}`, email, 'EX', 1800); // 30 min
      await RateLimiter.reset('reset_otp_verify', email);
      return { valid: true, resetToken };
    }

    return { valid: false };
  }

  static async resetPassword(newPassword: string, resetToken: string): Promise<void> {
    if (!resetToken) {
      throw new AuthorizationError('RESET_NOT_AUTHORIZED');
    }
    const email = await redis.get(`reset_token:${resetToken}`);
    if (!email) {
      throw new AuthorizationError('RESET_NOT_AUTHORIZED');
    }

    const hashedPassword = await hashPassword(newPassword);

    await prisma.user.update({
      where: { email },
      data: { passwordHash: hashedPassword }
    });

    await redis.del(`reset_token:${resetToken}`);
  }

  static async register(data: any, registerToken: string): Promise<{ accessToken: string, refreshToken: string }> {
    const { email, password, name, phone, address, cpf } = data;
    if (!registerToken) {
      throw new AuthorizationError('REGISTRATION_NOT_AUTHORIZED');
    }
    const tokenEmail = await redis.get(`register_token:${registerToken}`);
    if (!tokenEmail || tokenEmail !== email) {
      throw new AuthorizationError('REGISTRATION_NOT_AUTHORIZED');
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ConflictError('Você já possui uma conta registrada fora dos serviços Google.', 'OAUTH_CONFLICT'); // Assuming any existing is a conflict as per requirements
    }

    const hashedPassword = await hashPassword(password);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: hashedPassword,
        name,
        phone,
        cpf,
        addresses: {
          create: {
            cep: address.cep,
            street: address.street,
            number: address.number,
            complement: address.complement,
            district: address.district,
            city: address.city,
            state: address.state,
            isMain: true
          }
        }
      },
    });

    await redis.del(`register_token:${registerToken}`);

    const accessToken = await signAccessToken({
      userId: user.id,
      role: user.role,
      firstName: user.name ? user.name.split(' ')[0] : 'User'
    });
    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = this.hashValue(rawRefreshToken);

    await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: refreshTokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
      }
    });

    // Lazy cleanup of expired sessions
    prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(console.error);

    return { accessToken, refreshToken: rawRefreshToken };
  }

  static async login(email: string, password: string, ip: string): Promise<{ accessToken: string, refreshToken: string }> {
    await RateLimiter.check({
      prefix: 'login',
      ip,
      identifier: email,
      ipLimit: 15,
      identifierLimit: 5,
      windowSeconds: 900
    });

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      throw new AuthenticationError('Credenciais inválidas');
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      throw new AuthenticationError('Credenciais inválidas');
    }

    await RateLimiter.reset('login', email, ip);
    const accessToken = await signAccessToken({
      userId: user.id,
      role: user.role,
      firstName: user.name ? user.name.split(' ')[0] : 'User'
    });
    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = this.hashValue(rawRefreshToken);

    await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: refreshTokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
      }
    });

    // Lazy cleanup of expired sessions
    prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(console.error);

    return { accessToken, refreshToken: rawRefreshToken };
  }

  static async refreshSession(refreshTokenInput: string, ip?: string): Promise<{ accessToken: string, refreshToken: string }> {
    const refreshTokenHash = this.hashValue(refreshTokenInput);
    const session = await prisma.session.findUnique({
      where: { refreshTokenHash: refreshTokenHash },
      include: { user: true }
    });

    if (!session) {
      throw new AuthorizationError('INVALID_SESSION');
    }

    if (new Date() > session.expiresAt) {
      await prisma.session.delete({ where: { id: session.id } });
      throw new AuthorizationError('SESSION_EXPIRED');
    }

    const newAccessToken = await signAccessToken({
      userId: session.userId,
      role: (session as any).user.role,
      firstName: (session as any).user.name ? (session as any).user.name.split(' ')[0] : 'User'
    });
    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const newRefreshTokenHash = this.hashValue(rawRefreshToken);

    await prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: newRefreshTokenHash,
        ipAddress: ip || session.ipAddress
      }
    });

    return { accessToken: newAccessToken, refreshToken: rawRefreshToken };
  }

  static async logout(accessToken: string): Promise<void> {
    try {
      const payload = decodeJwt(accessToken);
      if (payload.jti && payload.exp) {
        const expiresInSeconds = payload.exp - Math.floor(Date.now() / 1000);
        if (expiresInSeconds > 0) {
          await redis.set(`blocklist:jti:${payload.jti}`, 'blocked', 'EX', expiresInSeconds);
        }
      }
    } catch (e) {
      // If token is completely invalid/malformed, ignore
    }
  }
}
