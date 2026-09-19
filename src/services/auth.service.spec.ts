import { AuthService } from './auth.service';
import { redis } from '@/lib/redis';
import { AuthenticationError, AuthorizationError, ConflictError, ExternalServiceError, RateLimitError } from '@/lib/errors';
import { decodeJwt } from 'jose';

// ─── Infrastructure mocks ─────────────────────────────────────────────────────

jest.mock('@/lib/redis', () => ({
  redis: {
    incr: jest.fn(),
    expire: jest.fn(),
    set: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
  },
}));

jest.mock('./email.service', () => ({
  sendOTPEmail: jest.fn(),
  sendGoogleAccountNoticeEmail: jest.fn(),
  sendExistingAccountNoticeEmail: jest.fn(),
}));

jest.mock('@/lib/auth/password', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed-password'),
  comparePassword: jest.fn().mockResolvedValue(true),
}));

const mockSessionCreate = jest.fn().mockResolvedValue({});
const makeSessionWhere = (overrides: Record<string, unknown> = {}) => ({
  update: jest.fn().mockResolvedValue({}),
  delete: jest.fn().mockResolvedValue({}),
  include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(null) }),
  first: jest.fn().mockResolvedValue(null),
  ...overrides,
});
const mockSessionWhere = jest.fn().mockReturnValue(makeSessionWhere());
const mockUserWhere = jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(null), update: jest.fn().mockResolvedValue({}) });
const mockUserCreate = jest.fn().mockResolvedValue({ id: '1', role: 'CUSTOMER', name: 'Test User', authProvider: 'LOCAL', cpf: null, phone: '11999' });

// Transaction mock — the cb receives a tx object that delegates to the same
// mockedDb.orm.* stubs so per-test mockReturnValueOnce overrides are respected.
// This is defined lazily via a factory re-applied in beforeEach.
const mockTransactionFn = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        User: { where: jest.fn(), create: jest.fn() },
        Address: { where: jest.fn(), create: jest.fn() },
        Session: { where: jest.fn(), create: jest.fn() },
      },
    },
    transaction: jest.fn(),
  },
}));

jest.mock('@/lib/rate-limiter', () => ({
  RateLimiter: {
    check: jest.fn().mockResolvedValue(undefined),
    reset: jest.fn().mockResolvedValue(undefined),
  },
}));

// ─── Inject mocks before each test ───────────────────────────────────────────
// We import db after jest.mock so the factory is already registered.
import { db } from '@/prisma/db';

// Cast through unknown: the jest.mock factory above replaces db with plain jest.fn() stubs,
// but TS still sees the real Prisma 8 CollectionImpl types which don't overlap with jest.Mock.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockedDb = db as unknown as Record<string, any>;

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('AuthService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Wire db.orm mocks fresh on each test so individual tests can override
    mockedDb.orm.public.User.where.mockReturnValue({ first: jest.fn().mockResolvedValue(null), update: jest.fn().mockResolvedValue({}) });
    mockedDb.orm.public.User.create.mockResolvedValue({ id: '1', role: 'CUSTOMER', name: 'Test User', authProvider: 'LOCAL', cpf: null, phone: '11999' });
    // Default: no Address row on file (profile incomplete unless a test overrides this).
    mockedDb.orm.public.Address.where.mockReturnValue({ first: jest.fn().mockResolvedValue(null) });
    mockedDb.orm.public.Session.where.mockReturnValue(makeSessionWhere());
    mockedDb.orm.public.Session.create.mockResolvedValue({});

    // Wire transaction to delegate to the SAME mockedDb.orm.* stubs so per-test
    // mockReturnValueOnce overrides propagate into the transaction callback.
    mockedDb.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        orm: {
          public: {
            User: { where: mockedDb.orm.public.User.where, create: mockedDb.orm.public.User.create },
            Address: { create: jest.fn().mockResolvedValue({}) },
            Session: { create: mockedDb.orm.public.Session.create, where: mockedDb.orm.public.Session.where },
          },
        },
      })
    );
  });

  // ── Pure helpers ─────────────────────────────────────────────────────────────

  describe('generateOTP', () => {
    it('generates a 6-digit string', () => {
      const otp = AuthService.generateOTP();
      expect(otp).toHaveLength(6);
      expect(Number(otp)).toBeGreaterThanOrEqual(100000);
      expect(Number(otp)).toBeLessThanOrEqual(999999);
    });
  });

  describe('hashValue', () => {
    it('hashes a value deterministically', () => {
      expect(AuthService.hashValue('test@example.com')).toBe(AuthService.hashValue('test@example.com'));
    });

    it('produces different hashes for different inputs', () => {
      expect(AuthService.hashValue('a')).not.toBe(AuthService.hashValue('b'));
    });
  });

  // ── requestOTP ───────────────────────────────────────────────────────────────

  describe('requestOTP', () => {
    it('throws RateLimitError when rate limit is exceeded', async () => {
      const { RateLimiter } = await import('@/lib/rate-limiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.requestOTP('test@example.com', '127.0.0.1')).rejects.toThrow(RateLimitError);
    });

    it('sends notice email and returns early for GOOGLE accounts', async () => {
      const { sendGoogleAccountNoticeEmail } = await import('./email.service');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ authProvider: 'GOOGLE' }) });
      await AuthService.requestOTP('google@test.com', '127.0.0.1');
      expect(sendGoogleAccountNoticeEmail).toHaveBeenCalledWith('google@test.com');
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('sends notice email and returns early for LOCAL accounts', async () => {
      const { sendExistingAccountNoticeEmail } = await import('./email.service');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ authProvider: 'LOCAL' }) });
      await AuthService.requestOTP('existing@test.com', '127.0.0.1');
      expect(sendExistingAccountNoticeEmail).toHaveBeenCalledWith('existing@test.com');
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('deletes stale OTP, stores new OTP hash in redis, and sends email', async () => {
      (redis.set as jest.Mock).mockResolvedValue('OK');
      await AuthService.requestOTP('test@example.com', '127.0.0.1');
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:register:'));
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('otp:register:'),
        expect.any(String),
        'EX',
        900,
      );
    });
  });

  // ── verifyOTP ────────────────────────────────────────────────────────────────

  describe('verifyOTP', () => {
    it('throws OTP_EXPIRED when hash is not in redis', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      await expect(AuthService.verifyOTP('test@example.com', '123456')).rejects.toThrow('OTP_EXPIRED');
    });

    it('returns { valid: false } when hash does not match', async () => {
      (redis.get as jest.Mock).mockResolvedValue('wronghash');
      const result = await AuthService.verifyOTP('test@example.com', '123456');
      expect(result).toEqual({ valid: false });
    });

    it('deletes OTP key (single-use), returns { valid: true, registerToken } when hash matches', async () => {
      const code = '123456';
      (redis.get as jest.Mock).mockResolvedValue(AuthService.hashValue(code));
      const result = await AuthService.verifyOTP('test@example.com', code);
      expect(result.valid).toBe(true);
      expect(result.registerToken).toBeDefined();
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:register:'));
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('register_token:'),
        'test@example.com',
        'EX',
        1800,
      );
    });

    it('deletes OTP key and re-throws when rate limiter throws', async () => {
      const { RateLimiter } = await import('@/lib/rate-limiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.verifyOTP('test@example.com', '123456')).rejects.toThrow(RateLimitError);
      expect(redis.del).toHaveBeenCalled();
    });
  });

  // ── register ──────────────────────────────────────────────────────────────────

  describe('register', () => {
    const validData = {
      email: 'new@test.com',
      password: 'pass123',
      name: 'User',
      phone: '11999',
      address: { cep: '123', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' },
    };

    it('throws AuthorizationError when registerToken is empty', async () => {
      await expect(AuthService.register(validData, '')).rejects.toThrow(AuthorizationError);
    });

    it('throws AuthorizationError when token email does not match payload email', async () => {
      (redis.get as jest.Mock).mockResolvedValue('other@test.com');
      await expect(AuthService.register(validData, 'some-token')).rejects.toThrow(AuthorizationError);
    });

    it('throws ConflictError when user already exists', async () => {
      (redis.get as jest.Mock).mockResolvedValue('new@test.com');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: '1' }) });
      await expect(AuthService.register(validData, 'some-token')).rejects.toThrow(ConflictError);
    });

    it('returns accessToken and refreshToken on successful registration', async () => {
      (redis.get as jest.Mock).mockResolvedValue('new@test.com');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      const result = await AuthService.register(validData, 'some-token');
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
    });
  });

  // ── isProfileComplete (shared completeness check) ───────────────────────────────

  describe('isProfileComplete', () => {
    it('returns false when cpf/phone are set but the user has zero Address rows', async () => {
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      const result = await AuthService.isProfileComplete({ id: 'u1', cpf: '11144477735', phone: '11999999999' });
      expect(result).toBe(false);
    });

    it('returns true once the user has at least one Address row', async () => {
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'addr1' }) });
      const result = await AuthService.isProfileComplete({ id: 'u1', cpf: '11144477735', phone: '11999999999' });
      expect(result).toBe(true);
    });

    it('returns false when cpf or phone is missing, without even checking for an address', async () => {
      const result = await AuthService.isProfileComplete({ id: 'u1', cpf: null, phone: '11999999999' });
      expect(result).toBe(false);
      expect(mockedDb.orm.public.Address.where).not.toHaveBeenCalled();
    });
  });

  // ── login ─────────────────────────────────────────────────────────────────────

  describe('login', () => {
    it('throws RateLimitError when rate limit is exceeded', async () => {
      const { RateLimiter } = await import('@/lib/rate-limiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.login('a@b.com', 'pass', '127.0.0.1')).rejects.toThrow(RateLimitError);
    });

    it('throws AuthenticationError when user does not exist', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      await expect(AuthService.login('a@b.com', 'pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
    });

    it('throws AuthenticationError for GOOGLE accounts', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', authProvider: 'GOOGLE', passwordHash: null }),
      });
      await expect(AuthService.login('a@b.com', 'pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
    });

    it('throws AuthenticationError when password is wrong', async () => {
      const { comparePassword } = await import('@/lib/auth/password');
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'CUSTOMER', name: 'User' }),
      });
      (comparePassword as jest.Mock).mockResolvedValueOnce(false);
      await expect(AuthService.login('a@b.com', 'wrongpass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
    });

    it('returns tokens on successful login', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'CUSTOMER', name: 'User' }),
      });
      const result = await AuthService.login('a@b.com', 'pass', '127.0.0.1');
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
    });

    it('bakes isProfileComplete: false into the token when cpf/phone are set but no Address exists', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'CUSTOMER', name: 'User', cpf: '11144477735', phone: '11999999999' }),
      });
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      const result = await AuthService.login('a@b.com', 'pass', '127.0.0.1');
      const payload = decodeJwt(result.accessToken);
      expect(payload.isProfileComplete).toBe(false);
    });

    it('bakes isProfileComplete: true into the token once cpf, phone, and an Address all exist', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'CUSTOMER', name: 'User', cpf: '11144477735', phone: '11999999999' }),
      });
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'addr1' }) });
      const result = await AuthService.login('a@b.com', 'pass', '127.0.0.1');
      const payload = decodeJwt(result.accessToken);
      expect(payload.isProfileComplete).toBe(true);
    });
  });

  // ── refreshSession ────────────────────────────────────────────────────────────

  describe('refreshSession', () => {
    it('throws AuthorizationError when session is not found', async () => {
      mockedDb.orm.public.Session.where.mockReturnValueOnce(
        makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(null) }) }),
      );
      await expect(AuthService.refreshSession('invalid-token')).rejects.toThrow(AuthorizationError);
    });

    it('throws AuthorizationError and deletes session when session is expired', async () => {
      const expiredSession = {
        id: 's1',
        userId: 'u1',
        expiresAt: new Date(Date.now() - 1000),
        refreshTokenHash: 'hash',
        ipAddress: null,
        user: { id: 'u1', role: 'CUSTOMER', name: 'User', authProvider: 'LOCAL' },
      };
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(expiredSession) }) }),
        )
        .mockReturnValueOnce({ delete: jest.fn().mockResolvedValue({}) });

      await expect(AuthService.refreshSession('expired-token')).rejects.toThrow(AuthorizationError);
    });

    it('returns new tokens for a valid session', async () => {
      const validSession = {
        id: 's1',
        userId: 'u1',
        refreshTokenHash: 'hash',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        user: { id: 'u1', role: 'CUSTOMER', name: 'User', authProvider: 'LOCAL', isProfileComplete: true },
      };
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(validSession) }) }),
        )
        .mockReturnValueOnce({ update: jest.fn().mockResolvedValue({}) });

      const result = await AuthService.refreshSession('valid-token');
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
    });

    it('re-computes isProfileComplete from cpf/phone/Address rather than trusting the stale session.user flag', async () => {
      const validSession = {
        id: 's1',
        userId: 'u1',
        refreshTokenHash: 'hash',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        // Stale/irrelevant flag on the joined user row — the real source is a fresh Address lookup.
        user: { id: 'u1', role: 'CUSTOMER', name: 'User', authProvider: 'LOCAL', cpf: '11144477735', phone: '11999999999', isProfileComplete: false },
      };
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(validSession) }) }),
        )
        .mockReturnValueOnce({ update: jest.fn().mockResolvedValue({}) });
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'addr1' }) });

      const result = await AuthService.refreshSession('valid-token');
      const payload = decodeJwt(result.accessToken);
      expect(payload.isProfileComplete).toBe(true);
    });
  });

  // ── logout ────────────────────────────────────────────────────────────────────

  describe('logout', () => {
    it('does not throw on malformed/expired access token', async () => {
      await expect(AuthService.logout('not.a.valid.token')).resolves.not.toThrow();
    });

    it('adds jti to blocklist when token has valid jti and exp', async () => {
      // Obtain a properly-structured JWT from signAccessToken (uses the crypto-based mock)
      const { signAccessToken } = await import('@/lib/auth/jwt');
      const accessToken = await signAccessToken({
        userId: 'u1',
        role: 'CUSTOMER',
        firstName: 'Test',
        authProvider: 'LOCAL',
      });
      await AuthService.logout(accessToken);
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('blocklist:jti:'),
        'blocked',
        'EX',
        expect.any(Number),
      );
    });
  });

  // ── resetPassword ─────────────────────────────────────────────────────────────

  describe('resetPassword', () => {
    it('throws AuthorizationError when resetToken is empty', async () => {
      await expect(AuthService.resetPassword('newPass', '')).rejects.toThrow(AuthorizationError);
    });

    it('throws AuthorizationError when token is not in redis', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      await expect(AuthService.resetPassword('newPass', 'invalid-token')).rejects.toThrow(AuthorizationError);
    });

    it('updates the password and deletes the token on success', async () => {
      (redis.get as jest.Mock).mockResolvedValue('user@test.com');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'u1' }) });
      mockedDb.orm.public.User.where.mockReturnValueOnce({ update: jest.fn().mockResolvedValue({}) });
      mockedDb.orm.public.Session.where.mockReturnValueOnce({ delete: jest.fn().mockResolvedValue({}) });
      await AuthService.resetPassword('newPass', 'valid-token');
      expect(redis.del).toHaveBeenCalledWith('reset_token:valid-token');
    });
  });

  // ── requestAdminMFA ──────────────────────────────────────────────────────────

  describe('requestAdminMFA', () => {
    const adminUser = { id: 'a1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'ADMIN', name: 'Admin' };

    it('throws RateLimitError when the admin_login limit is exceeded', async () => {
      const { RateLimiter } = await import('@/lib/rate-limiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.requestAdminMFA('admin@test.com', 'pass', '127.0.0.1')).rejects.toThrow(RateLimitError);
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('throws AuthenticationError when the user is not an ADMIN', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ ...adminUser, role: 'CUSTOMER' }),
      });
      await expect(AuthService.requestAdminMFA('admin@test.com', 'pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('throws AuthenticationError for a GOOGLE account even with ADMIN role', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ ...adminUser, authProvider: 'GOOGLE', passwordHash: null }),
      });
      await expect(AuthService.requestAdminMFA('admin@test.com', 'pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
    });

    it('throws AuthenticationError when the password is wrong', async () => {
      const { comparePassword } = await import('@/lib/auth/password');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      (comparePassword as jest.Mock).mockResolvedValueOnce(false);
      await expect(AuthService.requestAdminMFA('admin@test.com', 'wrong', '127.0.0.1')).rejects.toThrow(AuthenticationError);
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('deletes a stale code, stores a new hash at otp:admin_mfa:* and emails it on valid admin credentials', async () => {
      const { sendOTPEmail } = await import('./email.service');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      await AuthService.requestAdminMFA('admin@test.com', 'pass', '127.0.0.1');
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:admin_mfa:'));
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('otp:admin_mfa:'),
        expect.any(String),
        'EX',
        900,
      );
      expect(sendOTPEmail).toHaveBeenCalledWith('admin@test.com', expect.any(String));
    });

    it('does not store an OTP hash when the email send fails', async () => {
      const { sendOTPEmail } = await import('./email.service');
      (sendOTPEmail as jest.Mock).mockRejectedValueOnce(new ExternalServiceError('Failed to send OTP email'));
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      await expect(AuthService.requestAdminMFA('admin@test.com', 'pass', '127.0.0.1')).rejects.toThrow(ExternalServiceError);
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:admin_mfa:'));
      expect(redis.set).not.toHaveBeenCalled();
    });
  });

  // ── verifyAdminMFA ───────────────────────────────────────────────────────────

  describe('verifyAdminMFA', () => {
    const adminUser = { id: 'a1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'ADMIN', name: 'Admin' };

    it('throws OTP_EXPIRED when no code is stored', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      await expect(
        AuthService.verifyAdminMFA('admin@test.com', 'pass', '123456', '127.0.0.1'),
      ).rejects.toThrow('OTP_EXPIRED');
    });

    it('throws OTP_INVALID when the stored hash does not match the code', async () => {
      (redis.get as jest.Mock).mockResolvedValue('some-other-hash');
      await expect(
        AuthService.verifyAdminMFA('admin@test.com', 'pass', '123456', '127.0.0.1'),
      ).rejects.toThrow('OTP_INVALID');
    });

    it('deletes the code key and re-throws when the verify rate limiter trips', async () => {
      const { RateLimiter } = await import('@/lib/rate-limiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(
        AuthService.verifyAdminMFA('admin@test.com', 'pass', '123456', '127.0.0.1'),
      ).rejects.toThrow(RateLimitError);
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:admin_mfa:'));
    });

    it('consumes the code and mints tokens via login() on a matching password and code', async () => {
      const code = '123456';
      (redis.get as jest.Mock).mockResolvedValue(AuthService.hashValue(code));
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });

      const result = await AuthService.verifyAdminMFA('admin@test.com', 'pass', code, '127.0.0.1');

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:admin_mfa:'));
    });

    it('rejects sign-in when login() rejects the re-checked password', async () => {
      const { comparePassword } = await import('@/lib/auth/password');
      const code = '123456';
      (redis.get as jest.Mock).mockResolvedValue(AuthService.hashValue(code));
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      (comparePassword as jest.Mock).mockResolvedValueOnce(false);

      await expect(
        AuthService.verifyAdminMFA('admin@test.com', 'wrong', code, '127.0.0.1'),
      ).rejects.toThrow(AuthenticationError);
    });
  });

  // ── googleLoginOrRegister ─────────────────────────────────────────────────────

  describe('googleLoginOrRegister', () => {
    it('throws ConflictError when email belongs to a LOCAL account', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', authProvider: 'LOCAL' }),
      });
      await expect(AuthService.googleLoginOrRegister('local@test.com', 'Name')).rejects.toThrow(ConflictError);
    });

    it('returns isNewUser: true when creating a new google user', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      mockedDb.orm.public.User.create.mockResolvedValue({ id: '2', role: 'CUSTOMER', name: 'Name', authProvider: 'GOOGLE' });
      const result = await AuthService.googleLoginOrRegister('new@google.com', 'Name');
      expect(result.isNewUser).toBe(true);
    });

    it('returns isNewUser: false for a returning google user', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '3', authProvider: 'GOOGLE', role: 'CUSTOMER', name: 'Name' }),
      });
      const result = await AuthService.googleLoginOrRegister('existing@google.com', 'Name');
      expect(result.isNewUser).toBe(false);
    });

    it('returns accessToken and refreshToken', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '3', authProvider: 'GOOGLE', role: 'CUSTOMER', name: 'Name' }),
      });
      const result = await AuthService.googleLoginOrRegister('existing@google.com', 'Name');
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
    });

    it('returns isProfileComplete: false for a brand-new google user (no cpf/phone/address can exist yet)', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      mockedDb.orm.public.User.create.mockResolvedValue({ id: '2', role: 'CUSTOMER', name: 'Name', authProvider: 'GOOGLE', cpf: null, phone: null });
      const result = await AuthService.googleLoginOrRegister('new@google.com', 'Name');
      expect(result.isProfileComplete).toBe(false);
      const payload = decodeJwt(result.accessToken);
      expect(payload.isProfileComplete).toBe(false);
    });

    it('returns isProfileComplete: true for a returning google user with cpf, phone, and an address', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '3', authProvider: 'GOOGLE', role: 'CUSTOMER', name: 'Name', cpf: '11144477735', phone: '11999999999' }),
      });
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'addr1' }) });
      const result = await AuthService.googleLoginOrRegister('existing@google.com', 'Name');
      expect(result.isProfileComplete).toBe(true);
      const payload = decodeJwt(result.accessToken);
      expect(payload.isProfileComplete).toBe(true);
    });

    it('returns isProfileComplete: false for a returning google user missing only an address', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '3', authProvider: 'GOOGLE', role: 'CUSTOMER', name: 'Name', cpf: '11144477735', phone: '11999999999' }),
      });
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      const result = await AuthService.googleLoginOrRegister('existing@google.com', 'Name');
      expect(result.isProfileComplete).toBe(false);
    });
  });
});

