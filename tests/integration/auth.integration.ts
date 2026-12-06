import { CURRENT_TERMS_VERSION } from '@/lib/legal/termsVersion';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { ConflictError, AuthorizationError } from '@/lib/errors';
import { hashPassword } from '@/lib/auth/password';
import { GET as googleCallbackGET } from '@/app/api/auth/google/callback/route';
import { __mockCookieStore } from './__mocks__/next-headers';

describe('AuthService Integration (Database)', () => {
  
  const testEmail = 'integration@test.com';

  beforeAll(async () => {
    // Basic setup if needed
  });

  beforeEach(async () => {
    // Teardown is handled by tests/integration/setup.ts (per-worker DELETE + Redis prefix cleanup)
  });
  
  it('should successfully register a user and create a session in PostgreSQL', async () => {
    await redis.set(`register_token:mock-token`, testEmail, 'EX', 1800);
    
    const data = {
      agreeToTerms: true as const,
      email: testEmail,
      password: 'password123',
      name: 'Integration Test User',
      phone: '11999999999',
      address: {
        cep: '12345-678',
        street: 'Test St',
        number: '123',
        district: 'Center',
        city: 'Test City',
        state: 'TS'
      }
    };
    
    const { accessToken, refreshToken } = await AuthService.register(data, 'mock-token');
    
    expect(accessToken).toBeDefined();
    expect(refreshToken).toBeDefined();
    
    const user = await db.orm.public.User
      .where({ email: testEmail })
      .include('addresses')
      .include('sessions')
      .first();
    
    expect(user).not.toBeNull();
    expect(user?.name).toBe('Integration Test User');
    expect(user?.addresses).toHaveLength(1);
    // auth-terms-and-entry-fixes: the acceptance is recorded with its version.
    expect(user?.termsAcceptedAt).toBeTruthy();
    expect(user?.termsVersion).toBe(CURRENT_TERMS_VERSION);
    
    expect(user?.sessions).toHaveLength(1);
    const session = await db.orm.public.Session
      .where({ userId: user!.id })
      .first();

    expect(session).toBeDefined();
    expect(session?.refreshTokenHash).toBe(AuthService.hashValue(refreshToken));
  });
  
  it('should block registration if email already exists', async () => {
    await redis.set(`register_token:mock-token`, testEmail, 'EX', 1800);
    
    const data = {
      agreeToTerms: true as const,
      email: testEmail,
      password: 'password123',
      name: 'User One',
      phone: '11999999999',
      address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
    };
    await AuthService.register(data, 'mock-token');
    
    await redis.set(`register_token:mock-token`, testEmail, 'EX', 1800);
    
    await expect(AuthService.register(data, 'mock-token')).rejects.toThrow(ConflictError);
  });

  it('registers successfully with a CPF that another account already holds and stores 11 digits', async () => {
    const sharedCpf = '529.982.247-25';
    await redis.set('register_token:tok1', 'buyer1@test.com', 'EX', 1800);
    await AuthService.register(
      {
        agreeToTerms: true as const,
        email: 'buyer1@test.com',
        password: 'password123',
        name: 'Buyer One',
        phone: '11999999999',
        cpf: sharedCpf,
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' },
      },
      'tok1',
    );

    const user1 = await db.orm.public.User.where({ email: 'buyer1@test.com' }).first();
    expect(user1?.cpf).toBe('52998224725');

    await redis.set('register_token:tok2', 'buyer2@test.com', 'EX', 1800);
    await AuthService.register(
      {
        agreeToTerms: true as const,
        email: 'buyer2@test.com',
        password: 'password123',
        name: 'Buyer Two',
        phone: '11888888888',
        cpf: sharedCpf,
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' },
      },
      'tok2',
    );

    const user2 = await db.orm.public.User.where({ email: 'buyer2@test.com' }).first();
    expect(user2?.cpf).toBe('52998224725');
  });

  it('should rotate session successfully keeping the original expiration date', async () => {
    await redis.set(`register_token:mock-token`, testEmail, 'EX', 1800);
    
    const data = {
      agreeToTerms: true as const,
      email: testEmail,
      password: 'password123',
      name: 'Refresh Test User',
      phone: '11999999999',
      address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
    };
    const { refreshToken } = await AuthService.register(data, 'mock-token');
    
    const initialSession = await db.orm.public.Session.first();
    expect(initialSession).toBeDefined();
    
    const { refreshToken: newRefreshToken } = await AuthService.refreshSession(refreshToken, '127.0.0.1');
    
    const updatedSession = await db.orm.public.Session.first();
    expect(updatedSession).toBeDefined();
    
    expect(updatedSession?.id).toBe(initialSession?.id);
    expect(new Date(updatedSession!.expiresAt).getTime()).toBe(new Date(initialSession!.expiresAt).getTime());
    expect(updatedSession?.refreshTokenHash).not.toBe(initialSession?.refreshTokenHash);
    expect(newRefreshToken).toEqual(expect.any(String));
    expect(updatedSession?.refreshTokenHash).toBe(AuthService.hashValue(newRefreshToken!));
  });

  it('should deny refresh if session is expired in DB', async () => {
    await redis.set(`register_token:mock-token`, testEmail, 'EX', 1800);
    const data = {
      agreeToTerms: true as const,
      email: testEmail, password: 'password123', name: 'Refresh Expired User', phone: '11999999999',
      address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
    };
    const { refreshToken } = await AuthService.register(data, 'mock-token');

    await db.orm.public.Session
      .where({ refreshTokenHash: AuthService.hashValue(refreshToken) })
      .update({ expiresAt: new Date(Date.now() - 1000).toISOString() });

    await expect(AuthService.refreshSession(refreshToken, '127.0.0.1')).rejects.toThrow(AuthorizationError);

    // Should be deleted
    const remainingSessions = await db.orm.public.Session.all();
    expect(remainingSessions).toHaveLength(0);
  });

  describe('Action Token Security (Registration)', () => {
    it('should reject registration if token is missing', async () => {
      const data = {
        agreeToTerms: true as const,
        email: 'hacker@test.com', password: 'password', name: 'Hacker', phone: '1199',
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
      };
      await expect(AuthService.register(data, '')).rejects.toThrow(AuthorizationError);
    });

    it('should reject registration if email in payload does not match token', async () => {
      await redis.set('register_token:valid-token', 'victim@test.com', 'EX', 1800);
      const data = {
        agreeToTerms: true as const,
        email: 'hacker@test.com', password: 'password', name: 'Hacker', phone: '1199',
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
      };
      await expect(AuthService.register(data, 'valid-token')).rejects.toThrow(AuthorizationError);
    });

    it('should consume and delete token after registration', async () => {
      await redis.set('register_token:single-use', testEmail, 'EX', 1800);
      const data = {
        agreeToTerms: true as const,
        email: testEmail, password: 'password', name: 'User', phone: '1199',
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
      };
      await AuthService.register(data, 'single-use');
      const tokenExists = await redis.get('register_token:single-use');
      expect(tokenExists).toBeNull();
    });
  });

  describe('Password Reset Flow', () => {
    const resetEmail = 'reset@test.com';

    beforeEach(async () => {
      // Cria um usuário para o teste
      await redis.set(`register_token:mock-token`, resetEmail, 'EX', 1800);
      const data = {
        agreeToTerms: true as const,
        email: resetEmail,
        password: 'oldPassword123',
        name: 'Reset Test User',
        phone: '11999999999',
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' }
      };
      await AuthService.register(data, 'mock-token');
    });

    it('should request a password reset OTP and save it in redis', async () => {
      process.env.MOCK_OTP = '123456';
      await AuthService.requestPasswordReset(resetEmail, '127.0.0.1');

      const emailHash = AuthService.hashValue(resetEmail);
      const storedHash = await redis.get(`otp:reset:${emailHash}`);
      expect(storedHash).toBeDefined();
      
      const expectedOtpHash = AuthService.hashValue('123456');
      expect(storedHash).toBe(expectedOtpHash);
    });

    it('should verify password reset OTP and generate reset_token', async () => {
      const emailHash = AuthService.hashValue(resetEmail);
      const otpHash = AuthService.hashValue('123456');
      await redis.set(`otp:reset:${emailHash}`, otpHash, 'EX', 900);

      const { valid, resetToken } = await AuthService.verifyPasswordResetOTP(resetEmail, '123456');
      expect(valid).toBe(true);
      expect(resetToken).toBeDefined();

      const storedEmail = await redis.get(`reset_token:${resetToken}`);
      expect(storedEmail).toBe(resetEmail);
    });

    it('should reject password reset if token is missing', async () => {
      await expect(AuthService.resetPassword('newPassword', '')).rejects.toThrow(AuthorizationError);
    });

    it('should reset the password successfully with valid token and delete it', async () => {
      await redis.set(`reset_token:valid-reset-token`, resetEmail, 'EX', 1800);

      await AuthService.resetPassword('newPassword123', 'valid-reset-token');

      // Check if password changed by trying to login
      const { accessToken } = await AuthService.login(resetEmail, 'newPassword123', '127.0.0.1');
      expect(accessToken).toBeDefined();

      // reset_token should be deleted
      const storedToken = await redis.get(`reset_token:valid-reset-token`);
      expect(storedToken).toBeNull();
    });
  });

  describe('Google sign-in admin guard', () => {
    beforeEach(() => {
      __mockCookieStore.clear();
    });

    afterEach(() => {
      delete process.env.MOCK_GOOGLE_AUTH;
    });

    it('refuses MOCK_GOOGLE_AUTH callback for an admin created through create-admin (no Session row, no accessToken cookie)', async () => {
      const adminEmail = 'admin-victim@test.com';
      // Exactly the insert scripts/create-admin.ts performs:
      const admin = await db.orm.public.User.create({
        id: crypto.randomUUID(),
        name: 'Admin Victim',
        email: adminEmail,
        passwordHash: await hashPassword('AdminPass123!'),
        role: 'ADMIN',
        authProvider: 'local',
        updatedAt: new Date(),
      });

      process.env.MOCK_GOOGLE_AUTH = '1';
      __mockCookieStore.set('googleOAuthState', 'state-nonce-123');

      const searchParams = new URLSearchParams({
        code: 'mock-code',
        state: 'state-nonce-123',
        mock_email: adminEmail,
        mock_name: 'Admin Victim',
        mock_verified: 'true',
      });
      const req = new NextRequest(`http://localhost/api/auth/google/callback?${searchParams}`);
      const res = await googleCallbackGET(req);

      expect(res.headers.get('location')).toContain('error=GOOGLE_AUTH_FAILED');
      expect(__mockCookieStore.get('accessToken')).toBeUndefined();

      const sessions = await db.orm.public.Session.where({ userId: admin.id }).all();
      expect(sessions).toHaveLength(0);
    });
  });

});
