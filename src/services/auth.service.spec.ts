import { AuthService } from './auth.service';
import { redis } from '@/lib/redis';
import { ApplicationError, AuthenticationError, AuthorizationError, ConflictError, ExternalServiceError, RateLimitError, ValidationError } from '@/lib/errors';
import { decodeJwt } from 'jose';
import { NoticeLimiter } from '@/lib/noticeLimiter';
import {
  sendGoogleAccountNoticeEmail,
  sendPasswordAccountGoogleAttemptNoticeEmail,
  sendAdminStorefrontAttemptAlertEmail,
} from './email.service';

// ─── Infrastructure mocks ─────────────────────────────────────────────────────

jest.mock('@/lib/redis', () => ({
  redis: {
    incr: jest.fn(),
    expire: jest.fn(),
    set: jest.fn(),
    get: jest.fn(),
    getdel: jest.fn(),
    del: jest.fn(),
    // Token `iat` and the revoked-before bar read Redis's clock (TIME).
    time: jest.fn(async () => [String(Math.floor(Date.now() / 1000)), '0']),
  },
}));

jest.mock('./email.service', () => ({
  sendOTPEmail: jest.fn(),
  sendGoogleAccountNoticeEmail: jest.fn(),
  sendExistingAccountNoticeEmail: jest.fn(),
  sendPasswordAccountGoogleAttemptNoticeEmail: jest.fn(),
  sendAdminStorefrontAttemptAlertEmail: jest.fn(),
}));

jest.mock('@/lib/noticeLimiter', () => ({
  NoticeLimiter: { shouldSend: jest.fn().mockResolvedValue(true), release: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('@/lib/auth/password', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed-password'),
  comparePassword: jest.fn().mockResolvedValue(true),
}));

const makeSessionWhere = (overrides: Record<string, unknown> = {}) => ({
  update: jest.fn().mockResolvedValue({}),
  delete: jest.fn().mockResolvedValue({}),
  include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(null) }),
  first: jest.fn().mockResolvedValue(null),
  ...overrides,
});

const lowercaseLocal = 'local';

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        User: { where: jest.fn(), create: jest.fn(), first: jest.fn() },
        Address: { where: jest.fn(), create: jest.fn() },
        Session: { where: jest.fn(), create: jest.fn() },
      },
    },
    transaction: jest.fn(),
    // The account-row lock a sign-in takes before writing its session.
    raw: { sql: jest.fn(() => ({ returnsRow: () => ({ build: () => ({ statement: 'lock account row' }) }) })) },
  },
}));

/** Rows the account-row lock returns: one while the checked credentials are unchanged. */
let mockLockedAccountRows: Array<{ id: string }> = [{ id: '1' }];
async function* lockedAccountRows() {
  yield* mockLockedAccountRows;
}

// The CEP check is AddressService's own concern (address.service.spec.ts);
// here it only has to run before the registration token is consumed.
const mockAssertMatchesCep = jest.fn();
jest.mock('@/services/address.service', () => ({
  AddressService: { assertMatchesCep: (...args: unknown[]) => mockAssertMatchesCep(...args) },
}));

jest.mock('@/lib/rateLimiter', () => ({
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

/**
 * The thrown error, for asserting its `code` and user-facing copy
 * (auth "Auth failures carry distinct codes and pt-BR copy").
 */
async function caught(promise: Promise<unknown>): Promise<ApplicationError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApplicationError) return error;
    throw error;
  }
  throw new Error('expected a rejection');
}

/**
 * A decoy code hash was stored where a real one would be, with the same TTL,
 * and no code was ever emailed — so verification answers exactly as for a
 * real code (auth "Verification does not reveal the account").
 */
async function expectDecoyCode(prefix: 'register' | 'reset') {
  const { sendOTPEmail } = await import('./email.service');
  expect(redis.set).toHaveBeenCalledWith(expect.stringContaining(`otp:${prefix}:`), expect.stringMatching(/^[0-9a-f]{64}$/), 'EX', 900);
  expect(sendOTPEmail).not.toHaveBeenCalled();
}

/** A pt-BR sentence, never an internal identifier. */
const PT_BR_COPY = /^(?![A-Z_]+$)\S.*\.$/;

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('AuthService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Wire db.orm mocks fresh on each test so individual tests can override
    mockedDb.orm.public.User.where.mockReturnValue({ first: jest.fn().mockResolvedValue(null), update: jest.fn().mockResolvedValue({}) });
    mockedDb.orm.public.User.create.mockResolvedValue({ id: '1', role: 'CUSTOMER', name: 'Test User', authProvider: 'LOCAL', cpf: null, phone: '11999' });
    // Default: no Address row on file (profile incomplete unless a test overrides this).
    mockedDb.orm.public.Address.where.mockReturnValue({ first: jest.fn().mockResolvedValue(null) });
    mockedDb.orm.public.Address.create.mockResolvedValue({});
    mockedDb.orm.public.Session.where.mockReturnValue(makeSessionWhere());
    mockedDb.orm.public.Session.create.mockResolvedValue({});
    (NoticeLimiter.shouldSend as jest.Mock).mockResolvedValue(true);
    mockLockedAccountRows = [{ id: '1' }];

    // Wire transaction to delegate to the SAME mockedDb.orm.* stubs so per-test
    // mockReturnValueOnce overrides propagate into the transaction callback.
    mockedDb.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        query: lockedAccountRows,
        orm: {
          public: {
            User: { where: mockedDb.orm.public.User.where, create: mockedDb.orm.public.User.create },
            Address: { create: mockedDb.orm.public.Address.create },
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
      const { RateLimiter } = await import('@/lib/rateLimiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.requestOTP('test@example.com', '127.0.0.1')).rejects.toThrow(RateLimitError);
    });

    it('sends notice email and returns early for GOOGLE accounts', async () => {
      const { sendGoogleAccountNoticeEmail } = await import('./email.service');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ authProvider: 'GOOGLE' }) });
      await AuthService.requestOTP('google@test.com', '127.0.0.1');
      expect(sendGoogleAccountNoticeEmail).toHaveBeenCalledWith('google@test.com');
      await expectDecoyCode('register');
    });

    it('sends notice email and returns early for LOCAL accounts', async () => {
      const { sendExistingAccountNoticeEmail } = await import('./email.service');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ authProvider: 'LOCAL' }) });
      await AuthService.requestOTP('existing@test.com', '127.0.0.1');
      expect(sendExistingAccountNoticeEmail).toHaveBeenCalledWith('existing@test.com');
      await expectDecoyCode('register');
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

    // auth "Email delivery failure does not reveal the account".
    describe('when the email cannot be delivered', () => {
      it('an existing account\'s failed notice and a new email\'s failed code reject identically', async () => {
        const { sendExistingAccountNoticeEmail, sendOTPEmail } = await import('./email.service');
        (sendExistingAccountNoticeEmail as jest.Mock).mockRejectedValueOnce(
          new ExternalServiceError('Failed to send email: Tentativa de cadastro - Conta existente'),
        );
        mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ authProvider: 'LOCAL' }) });
        const existing = await caught(AuthService.requestOTP('existing@test.com', '127.0.0.1'));

        (sendOTPEmail as jest.Mock).mockRejectedValueOnce(new ExternalServiceError('Failed to send email: Seu código'));
        const fresh = await caught(AuthService.requestOTP('new@test.com', '127.0.0.1'));

        for (const error of [existing, fresh]) {
          expect(error).toBeInstanceOf(ExternalServiceError);
          expect(error.code).toBe('EMAIL_DELIVERY_FAILED');
          expect(error.statusCode).toBe(502);
          expect(error.userMessage).toBe('Não foi possível enviar o e-mail agora. Tente novamente em instantes.');
        }
        expect(existing.message).toContain('Conta existente');
      });

      it('a Google account\'s failed notice rejects the same way', async () => {
        const { sendGoogleAccountNoticeEmail } = await import('./email.service');
        (sendGoogleAccountNoticeEmail as jest.Mock).mockRejectedValueOnce(new Error('ECONNRESET'));
        mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ authProvider: 'GOOGLE' }) });

        const error = await caught(AuthService.requestOTP('google@test.com', '127.0.0.1'));

        expect(error.code).toBe('EMAIL_DELIVERY_FAILED');
        expect(error.userMessage).toBe('Não foi possível enviar o e-mail agora. Tente novamente em instantes.');
      });
    });
  });

  // ── requestPasswordReset ─────────────────────────────────────────────────────

  // auth "Password recovery without account disclosure".
  describe('requestPasswordReset', () => {
    it('resolves for an unknown email without storing a usable code or sending anything', async () => {
      const { sendOTPEmail, sendGoogleAccountNoticeEmail } = await import('./email.service');
      mockedDb.orm.public.User.first.mockResolvedValueOnce(null);

      await expect(AuthService.requestPasswordReset('nobody@test.com', '127.0.0.1')).resolves.toBeUndefined();

      await expectDecoyCode('reset');
      expect(sendOTPEmail).not.toHaveBeenCalled();
      expect(sendGoogleAccountNoticeEmail).not.toHaveBeenCalled();
    });

    it('resolves for a Google account after sending the notice, storing no usable code', async () => {
      const { sendGoogleAccountNoticeEmail } = await import('./email.service');
      mockedDb.orm.public.User.first.mockResolvedValueOnce({ authProvider: 'GOOGLE' });

      await expect(AuthService.requestPasswordReset('google@test.com', '127.0.0.1')).resolves.toBeUndefined();

      expect(sendGoogleAccountNoticeEmail).toHaveBeenCalledWith('google@test.com');
      await expectDecoyCode('reset');
    });

    it('stores a hashed code and emails it for a local account', async () => {
      const { sendOTPEmail } = await import('./email.service');
      mockedDb.orm.public.User.first.mockResolvedValueOnce({ authProvider: 'LOCAL' });

      await AuthService.requestPasswordReset('local@test.com', '127.0.0.1');

      expect(redis.set).toHaveBeenCalledWith(expect.stringContaining('otp:reset:'), expect.any(String), 'EX', 900);
      expect(sendOTPEmail).toHaveBeenCalledWith('local@test.com', expect.any(String), 'password-reset');
    });

    it.each([
      ['the reset code', 'LOCAL', 'sendOTPEmail'],
      ['the Google notice', 'GOOGLE', 'sendGoogleAccountNoticeEmail'],
    ])('resolves when %s cannot be delivered, logging the failure', async (_label, authProvider, sender) => {
      const emailService = (await import('./email.service')) as unknown as Record<string, jest.Mock>;
      emailService[sender].mockRejectedValueOnce(new ExternalServiceError('Failed to send email: SECRET_SUBJECT'));
      mockedDb.orm.public.User.first.mockResolvedValueOnce({ authProvider });
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      await expect(AuthService.requestPasswordReset('known@test.com', '127.0.0.1')).resolves.toBeUndefined();

      expect(errorSpy.mock.calls.flat().some((arg) => String(arg).includes('SECRET_SUBJECT'))).toBe(true);
      errorSpy.mockRestore();
    });

    it('only swallows delivery failures: a bug while building the email still surfaces', async () => {
      const { sendOTPEmail } = await import('./email.service');
      (sendOTPEmail as jest.Mock).mockRejectedValueOnce(new TypeError('template variable missing'));
      mockedDb.orm.public.User.first.mockResolvedValueOnce({ authProvider: 'LOCAL' });

      await expect(AuthService.requestPasswordReset('known@test.com', '127.0.0.1')).rejects.toThrow(TypeError);
    });

    it('still throws RateLimitError when the request limit is exceeded', async () => {
      const { RateLimiter } = await import('@/lib/rateLimiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.requestPasswordReset('a@b.com', '127.0.0.1')).rejects.toThrow(RateLimitError);
    });
  });

  // ── verifyPasswordResetOTP ───────────────────────────────────────────────────

  describe('verifyPasswordResetOTP', () => {
    it('throws OTP_EXPIRED with pt-BR copy when no code is stored', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      const error = await caught(AuthService.verifyPasswordResetOTP('a@b.com', '123456'));
      expect(error).toBeInstanceOf(AuthenticationError);
      expect(error.code).toBe('OTP_EXPIRED');
      expect(error.userMessage).toBe('Seu código expirou. Solicite um novo.');
    });
  });

  // ── verifyOTP ────────────────────────────────────────────────────────────────

  describe('verifyOTP', () => {
    it('throws OTP_EXPIRED with pt-BR copy when hash is not in redis', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      const error = await caught(AuthService.verifyOTP('test@example.com', '123456'));
      expect(error).toBeInstanceOf(AuthenticationError);
      expect(error.code).toBe('OTP_EXPIRED');
      expect(error.userMessage).toBe('Seu código expirou. Solicite um novo.');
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
      const { RateLimiter } = await import('@/lib/rateLimiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(AuthService.verifyOTP('test@example.com', '123456')).rejects.toThrow(RateLimitError);
      expect(redis.del).toHaveBeenCalled();
    });
  });

  // ── register ──────────────────────────────────────────────────────────────────

  describe('register', () => {
    const validData = {
      agreeToTerms: true as const,
      email: 'new@test.com',
      password: 'pass123',
      name: 'User',
      phone: '11999',
      address: { cep: '123', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' },
    };

    it('throws REGISTRATION_NOT_AUTHORIZED with pt-BR copy when registerToken is empty', async () => {
      const error = await caught(AuthService.register(validData, ''));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('REGISTRATION_NOT_AUTHORIZED');
      expect(error.userMessage).toMatch(PT_BR_COPY);
    });

    it('throws REGISTRATION_NOT_AUTHORIZED when token email does not match payload email', async () => {
      (redis.get as jest.Mock).mockResolvedValue('other@test.com');
      const error = await caught(AuthService.register(validData, 'some-token'));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('REGISTRATION_NOT_AUTHORIZED');
      expect(error.userMessage).toMatch(PT_BR_COPY);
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

    it('normalizes the CPF to 11 digits when creating the user', async () => {
      (redis.get as jest.Mock).mockResolvedValue('new@test.com');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      await AuthService.register({ ...validData, cpf: '529.982.247-25' }, 'some-token');
      expect(mockedDb.orm.public.User.create).toHaveBeenCalledWith(
        expect.objectContaining({ cpf: '52998224725' }),
      );
    });

    it('checks the address against its CEP before consuming the token, so a fix can be retried', async () => {
      (redis.get as jest.Mock).mockResolvedValue('new@test.com');
      mockAssertMatchesCep.mockRejectedValueOnce(new ValidationError('O estado não corresponde ao CEP.'));

      await expect(AuthService.register(validData, 'some-token')).rejects.toThrow('O estado não corresponde ao CEP.');
      expect(mockAssertMatchesCep).toHaveBeenCalledWith(validData.address);
      expect(redis.del).not.toHaveBeenCalledWith('register_token:some-token');
    });

    it('persists Address.ibge returned by assertMatchesCep (and null when unavailable)', async () => {
      (redis.get as jest.Mock).mockResolvedValue('new@test.com');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });
      mockAssertMatchesCep.mockResolvedValueOnce({ ibge: '3550308' });

      await AuthService.register(validData, 'some-token');
      expect(mockedDb.orm.public.Address.create).toHaveBeenCalledWith(
        expect.objectContaining({ ibge: '3550308' }),
      );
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
      const { RateLimiter } = await import('@/lib/rateLimiter');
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

    it('throws AuthenticationError when an ADMIN account attempts storefront login with correct password', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'admin-1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'ADMIN', name: 'Admin' }),
      });
      await expect(AuthService.login('admin@test.com', 'pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
    });

    it('throws AuthenticationError when account has an unknown auth provider', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'u-unknown', authProvider: 'FACEBOOK', passwordHash: 'hash', role: 'CUSTOMER', name: 'User' }),
      });
      await expect(AuthService.login('unknown@test.com', 'pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
    });

    it('authenticates a CUSTOMER account stored with lowercase "local" provider', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'u-local', authProvider: lowercaseLocal, passwordHash: 'hash', role: 'CUSTOMER', name: 'Local User' }),
      });
      const result = await AuthService.login('local@test.com', 'pass', '127.0.0.1');
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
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

    it('writes the session only while the account still has the e-mail and hash it checked (row locked)', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', email: 'a@b.com', authProvider: 'LOCAL', passwordHash: 'old-hash', role: 'CUSTOMER', name: 'User' }),
      });

      await AuthService.login('a@b.com', 'old-pass', '127.0.0.1');

      const [sqlParts, ...values] = mockedDb.raw.sql.mock.calls[0];
      expect(sqlParts.join('?')).toMatch(/FOR UPDATE$/);
      expect(values).toEqual(['1', 'a@b.com', 'old-hash']);
      expect(mockedDb.orm.public.Session.create).toHaveBeenCalled();
    });

    it('refuses, writing no session, when the credentials changed while the old ones were being checked', async () => {
      mockLockedAccountRows = [];
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', email: 'a@b.com', authProvider: 'LOCAL', passwordHash: 'old-hash', role: 'CUSTOMER', name: 'User' }),
      });

      await expect(AuthService.login('a@b.com', 'old-pass', '127.0.0.1')).rejects.toThrow(AuthenticationError);
      expect(mockedDb.orm.public.Session.create).not.toHaveBeenCalled();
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
      const error = await caught(AuthService.refreshSession('invalid-token'));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('INVALID_SESSION');
      expect(error.userMessage).toMatch(PT_BR_COPY);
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
        .mockReturnValueOnce({ updateAndCount: jest.fn().mockResolvedValue(1) });

      const result = await AuthService.refreshSession('valid-token');
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
    });

    it('returns the unchanged absolute expiresAt on rotation without extending Session.expiresAt', async () => {
      const fixedExpiresAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const validSession = {
        id: 's-abs',
        userId: 'u-abs',
        refreshTokenHash: 'hash',
        ipAddress: '127.0.0.1',
        expiresAt: fixedExpiresAt,
        user: { id: 'u-abs', role: 'CUSTOMER', name: 'Buyer', authProvider: 'LOCAL' },
      };
      const updateAndCount = jest.fn().mockResolvedValue(1);
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(validSession) }) }),
        )
        .mockReturnValueOnce({ updateAndCount });

      const result = await AuthService.refreshSession('valid-token');
      expect(result.expiresAt).toEqual(fixedExpiresAt);
      expect(updateAndCount).toHaveBeenCalledWith(
        expect.not.objectContaining({ expiresAt: expect.anything() }),
      );
    });

    it('updates userAgent on refreshSession (truncated to 512 chars) and preserves existing when omitted', async () => {
      const fixedExpiresAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const validSession = {
        id: 's-ua',
        userId: 'u-ua',
        refreshTokenHash: 'hash',
        ipAddress: '10.0.0.1',
        userAgent: 'OldUA/1.0',
        expiresAt: fixedExpiresAt,
        user: { id: 'u-ua', role: 'CUSTOMER', name: 'Buyer', authProvider: 'LOCAL' },
      };
      const updateAndCount1 = jest.fn().mockResolvedValue(1);
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(validSession) }) }),
        )
        .mockReturnValueOnce({ updateAndCount: updateAndCount1 });

      const longUa = 'X'.repeat(600);
      await AuthService.refreshSession('valid-token', 'storefront', '203.0.113.5', longUa);
      expect(updateAndCount1).toHaveBeenCalledWith(
        expect.objectContaining({
          ipAddress: '203.0.113.5',
          userAgent: 'X'.repeat(512),
        }),
      );

      const updateAndCount2 = jest.fn().mockResolvedValue(1);
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(validSession) }) }),
        )
        .mockReturnValueOnce({ updateAndCount: updateAndCount2 });

      await AuthService.refreshSession('valid-token', 'storefront', undefined, '   ');
      expect(updateAndCount2).toHaveBeenCalledWith(
        expect.objectContaining({
          ipAddress: '10.0.0.1',
          userAgent: 'OldUA/1.0',
        }),
      );
    });

    it('returns the unchanged absolute expiresAt on the grace path', async () => {
      const fixedExpiresAt = new Date(Date.now() + 36 * 60 * 60 * 1000);
      const validSession = {
        id: 's-grace',
        userId: 'u-grace',
        refreshTokenHash: 'rotated-hash',
        ipAddress: '127.0.0.1',
        expiresAt: fixedExpiresAt,
        user: { id: 'u-grace', role: 'CUSTOMER', name: 'Buyer', authProvider: 'LOCAL' },
      };
      (redis.get as jest.Mock).mockResolvedValueOnce('s-grace');
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(null) }) }),
        )
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(validSession) }) }),
        )
        .mockReturnValueOnce(makeSessionWhere({ first: jest.fn().mockResolvedValue({ id: 's-grace' }) }));

      const result = await AuthService.refreshSession('just-rotated-token');
      expect(result.refreshToken).toBeUndefined();
      expect(result.expiresAt).toEqual(fixedExpiresAt);
    });

    it('refuses an ADMIN session when realm is storefront', async () => {
      const adminSession = {
        id: 's-admin',
        userId: 'u-admin',
        refreshTokenHash: 'hash',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        user: { id: 'u-admin', role: 'ADMIN', name: 'Admin', authProvider: 'LOCAL' },
      };
      mockedDb.orm.public.Session.where.mockReturnValueOnce(
        makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(adminSession) }) }),
      );

      const error = await caught(AuthService.refreshSession('admin-token', 'storefront'));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('INVALID_SESSION');
    });

    it('refuses a CUSTOMER session when realm is admin', async () => {
      const customerSession = {
        id: 's-cust',
        userId: 'u-cust',
        refreshTokenHash: 'hash',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        user: { id: 'u-cust', role: 'CUSTOMER', name: 'Buyer', authProvider: 'LOCAL' },
      };
      mockedDb.orm.public.Session.where.mockReturnValueOnce(
        makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(customerSession) }) }),
      );

      const error = await caught(AuthService.refreshSession('customer-token', 'admin'));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('INVALID_SESSION');
    });

    it('issues an admin-audience token when realm is admin for an ADMIN session', async () => {
      const adminSession = {
        id: 's-admin',
        userId: 'u-admin',
        refreshTokenHash: 'hash',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        user: { id: 'u-admin', role: 'ADMIN', name: 'Admin', authProvider: 'LOCAL' },
      };
      mockedDb.orm.public.Session.where
        .mockReturnValueOnce(
          makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(adminSession) }) }),
        )
        .mockReturnValueOnce({ updateAndCount: jest.fn().mockResolvedValue(1) });

      const result = await AuthService.refreshSession('admin-token', 'admin');
      const payload = decodeJwt(result.accessToken);
      expect(payload.aud).toBe('admin');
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
        .mockReturnValueOnce({ updateAndCount: jest.fn().mockResolvedValue(1) });
      mockedDb.orm.public.Address.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'addr1' }) });

      const result = await AuthService.refreshSession('valid-token');
      const payload = decodeJwt(result.accessToken);
      expect(payload.isProfileComplete).toBe(true);
    });

    // `session-state-consistency` D4: atomic rotation + 30 s reuse grace window.
    describe('concurrent-refresh grace window', () => {
      const liveSession = () => ({
        id: 's1',
        userId: 'u1',
        refreshTokenHash: AuthService.hashValue('presented-token'),
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        user: { id: 'u1', role: 'CUSTOMER', name: 'Ana Silva', authProvider: 'LOCAL' },
      });
      const sessionLookup = (row: unknown) =>
        makeSessionWhere({ include: jest.fn().mockReturnValue({ first: jest.fn().mockResolvedValue(row) }) });

      // `clearAllMocks` keeps unconsumed `mockReturnValueOnce` queues; drain them so one
      // test's leftovers can't leak into the next.
      beforeEach(() => {
        mockedDb.orm.public.Session.where.mockReset();
        mockedDb.orm.public.Session.where.mockReturnValue(makeSessionWhere());
        (redis.get as jest.Mock).mockReset();
      });

      it('rotates with a compare-and-swap on the presented hash and records the old hash in the grace key', async () => {
        const updateAndCount = jest.fn().mockResolvedValue(1);
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce(sessionLookup(liveSession()))
          .mockReturnValueOnce({ updateAndCount });

        const result = await AuthService.refreshSession('presented-token');

        expect(result.refreshToken).toEqual(expect.any(String));
        expect(mockedDb.orm.public.Session.where).toHaveBeenLastCalledWith({
          id: 's1',
          refreshTokenHash: AuthService.hashValue('presented-token'),
        });
        expect(updateAndCount).toHaveBeenCalledWith(
          expect.objectContaining({ refreshTokenHash: AuthService.hashValue(result.refreshToken!) }),
        );
        expect(redis.set).toHaveBeenCalledWith(
          `auth:refresh_grace:${AuthService.hashValue('presented-token')}`,
          's1',
          'EX',
          30,
          'NX',
        );
      });

      it('returns an access token only when a concurrent refresh won the rotation (CAS miss)', async () => {
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce(sessionLookup(liveSession()))
          .mockReturnValueOnce({ updateAndCount: jest.fn().mockResolvedValue(0) })
          .mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 's1' }) }); // still exists

        const result = await AuthService.refreshSession('presented-token');

        expect(decodeJwt(result.accessToken).userId).toBe('u1');
        expect(result.refreshToken).toBeUndefined();
      });

      // D7: a 0-row swap because logout deleted the session is not a lost race.
      it('refuses when the CAS missed because the session was revoked mid-flight', async () => {
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce(sessionLookup(liveSession()))
          .mockReturnValueOnce({ updateAndCount: jest.fn().mockResolvedValue(0) })
          .mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });

        await expect(AuthService.refreshSession('presented-token')).rejects.toThrow(AuthorizationError);
        expect(mockedDb.orm.public.Session.where).toHaveBeenLastCalledWith({ id: 's1' });
      });

      it('honours a just-rotated token found only in the grace key, without rotating again', async () => {
        const updateAndCount = jest.fn();
        (redis.get as jest.Mock).mockResolvedValueOnce('s1');
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce(sessionLookup(null)) // hash no longer on the row
          .mockReturnValueOnce(sessionLookup({ ...liveSession(), refreshTokenHash: 'winner-hash' }))
          // Re-read after signing: the session still exists.
          .mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 's1' }) })
          .mockReturnValue({ updateAndCount });

        const result = await AuthService.refreshSession('presented-token');

        expect(redis.get).toHaveBeenCalledWith(`auth:refresh_grace:${AuthService.hashValue('presented-token')}`);
        expect(mockedDb.orm.public.Session.where).toHaveBeenNthCalledWith(2, { id: 's1' });
        expect(decodeJwt(result.accessToken).userId).toBe('u1');
        expect(result.refreshToken).toBeUndefined();
        expect(updateAndCount).not.toHaveBeenCalled();
      });

      it('refuses a grace-key token whose session a credential change ended while it was being signed', async () => {
        (redis.get as jest.Mock).mockResolvedValueOnce('s1');
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce(sessionLookup(null))
          .mockReturnValueOnce(sessionLookup({ ...liveSession(), refreshTokenHash: 'winner-hash' }))
          .mockReturnValueOnce({ first: jest.fn().mockResolvedValue(null) });

        const error = await caught(AuthService.refreshSession('presented-token'));

        expect(error).toBeInstanceOf(AuthorizationError);
        expect(error.code).toBe('INVALID_SESSION');
      });

      it('refuses a rotated-away token once the grace key has expired', async () => {
        (redis.get as jest.Mock).mockResolvedValueOnce(null);
        mockedDb.orm.public.Session.where.mockReturnValueOnce(sessionLookup(null));

        await expect(AuthService.refreshSession('presented-token')).rejects.toThrow(AuthorizationError);
      });

      it('refuses a grace-window token whose session has since expired, and deletes the session', async () => {
        const del = jest.fn().mockResolvedValue({});
        (redis.get as jest.Mock).mockResolvedValueOnce('s1');
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce(sessionLookup(null))
          .mockReturnValueOnce(sessionLookup({ ...liveSession(), expiresAt: new Date(Date.now() - 1000) }))
          .mockReturnValueOnce({ delete: del });

        await expect(AuthService.refreshSession('presented-token')).rejects.toThrow(AuthorizationError);
        expect(del).toHaveBeenCalled();
      });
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

    it('a failed blocklist write still revokes the session, then surfaces as an InfrastructureError', async () => {
      const { signAccessToken } = await import('@/lib/auth/jwt');
      const { InfrastructureError } = await import('@/lib/errors');
      const accessToken = await signAccessToken({ userId: 'u1', role: 'CUSTOMER', firstName: 'Test', authProvider: 'LOCAL' });
      (redis.set as jest.Mock).mockRejectedValueOnce(new Error('ECONNREFUSED'));
      const deleteAndCount = jest.fn().mockResolvedValue(1);
      mockedDb.orm.public.Session.where.mockReturnValueOnce({ deleteAndCount });

      await expect(AuthService.logout(accessToken, 'rt')).rejects.toBeInstanceOf(InfrastructureError);
      expect(deleteAndCount).toHaveBeenCalled();
    });

    // `session-state-consistency` D7: logout revokes the refresh session too.
    describe('session revocation', () => {
      const graceKey = `auth:refresh_grace:${AuthService.hashValue('rt')}`;

      beforeEach(() => {
        mockedDb.orm.public.Session.where.mockReset();
        (redis.get as jest.Mock).mockReset();
      });

      it("deletes the Session the refresh token belongs to and drops its grace key", async () => {
        const deleteAndCount = jest.fn().mockResolvedValue(1);
        mockedDb.orm.public.Session.where.mockReturnValueOnce({ deleteAndCount });

        await AuthService.logout(undefined, 'rt');

        expect(mockedDb.orm.public.Session.where).toHaveBeenCalledWith({ refreshTokenHash: AuthService.hashValue('rt') });
        expect(deleteAndCount).toHaveBeenCalled();
        expect(redis.del).toHaveBeenCalledWith(graceKey);
      });

      it('revokes the session of a just-rotated token through its grace key', async () => {
        const byId = jest.fn().mockResolvedValue(1);
        (redis.get as jest.Mock).mockResolvedValueOnce('s1');
        mockedDb.orm.public.Session.where
          .mockReturnValueOnce({ deleteAndCount: jest.fn().mockResolvedValue(0) })
          .mockReturnValueOnce({ deleteAndCount: byId });

        await AuthService.logout(undefined, 'rt');

        expect(redis.get).toHaveBeenCalledWith(graceKey);
        expect(mockedDb.orm.public.Session.where).toHaveBeenLastCalledWith({ id: 's1' });
        expect(byId).toHaveBeenCalled();
        expect(redis.del).toHaveBeenCalledWith(graceKey);
      });

      it('succeeds with an unknown refresh token', async () => {
        (redis.get as jest.Mock).mockResolvedValueOnce(null);
        mockedDb.orm.public.Session.where.mockReturnValueOnce({ deleteAndCount: jest.fn().mockResolvedValue(0) });
        await expect(AuthService.logout(undefined, 'rt')).resolves.toBeUndefined();
      });

      it('touches no session without a refresh token', async () => {
        await AuthService.logout('not.a.valid.token');
        expect(mockedDb.orm.public.Session.where).not.toHaveBeenCalled();
      });
    });
  });

  // ── resetPassword ─────────────────────────────────────────────────────────────

  describe('reissueAccessToken', () => {
    it('refuses an ADMIN account (treated as signed out)', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'ADMIN', authProvider: 'LOCAL' }),
      });
      await expect(AuthService.reissueAccessToken('admin-1', 'device-refresh')).rejects.toThrow(AuthorizationError);
    });

    it('re-issues token for CUSTOMER with normalized authProvider', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'u1', role: 'CUSTOMER', authProvider: lowercaseLocal, name: 'User' }),
      });
      // The device's refresh session is still on file.
      mockedDb.orm.public.Session.where.mockReturnValue(makeSessionWhere({ first: jest.fn().mockResolvedValue({ id: 's1' }) }));
      const token = await AuthService.reissueAccessToken('u1', 'device-refresh');
      expect(token).toBeDefined();
      const payload = decodeJwt(token as string);
      expect(payload.authProvider).toBe('LOCAL');
      expect(payload.role).toBe('CUSTOMER');
    });

    // auth "Credential changes end the account's other sessions": a device the
    // change signed out must not get a fresh token through a claim update.
    it('issues nothing when the device\'s refresh session is gone (ended by a credential change)', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'u1', role: 'CUSTOMER', authProvider: 'LOCAL', name: 'User' }),
      });
      mockedDb.orm.public.Session.where.mockReturnValue(makeSessionWhere({ first: jest.fn().mockResolvedValue(null) }));
      (redis.get as jest.Mock).mockResolvedValue(null);
      expect(await AuthService.reissueAccessToken('u1', 'device-refresh')).toBeNull();
    });

    it('issues nothing without a refresh token', async () => {
      expect(await AuthService.reissueAccessToken('u1', undefined)).toBeNull();
    });

    it('checks the session after signing, so a change deleting it meanwhile still refuses the token', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'u1', role: 'CUSTOMER', authProvider: 'LOCAL', name: 'User' }),
      });
      const order: string[] = [];
      (redis.time as jest.Mock).mockImplementationOnce(async () => {
        order.push('sign');
        return [String(Math.floor(Date.now() / 1000)), '0'];
      });
      mockedDb.orm.public.Session.where.mockReturnValue(
        makeSessionWhere({ first: jest.fn(async () => { order.push('session check'); return { id: 's1' }; }) }),
      );
      await AuthService.reissueAccessToken('u1', 'device-refresh');
      expect(order[0]).toBe('sign');
      expect(order).toContain('session check');
    });
  });

  describe('resetPassword', () => {
    it('throws RESET_NOT_AUTHORIZED with pt-BR copy when resetToken is empty', async () => {
      const error = await caught(AuthService.resetPassword('newPass', ''));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('RESET_NOT_AUTHORIZED');
      expect(error.userMessage).toMatch(PT_BR_COPY);
    });

    it('throws RESET_NOT_AUTHORIZED when token is not in redis', async () => {
      (redis.getdel as jest.Mock).mockResolvedValue(null);
      const error = await caught(AuthService.resetPassword('newPass', 'invalid-token'));
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('RESET_NOT_AUTHORIZED');
      expect(error.userMessage).toMatch(PT_BR_COPY);
    });

    it('updates the password and consumes the token on success', async () => {
      (redis.getdel as jest.Mock).mockResolvedValue('user@test.com');
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue({ id: 'u1' }) });
      mockedDb.orm.public.User.where.mockReturnValueOnce({ update: jest.fn().mockResolvedValue({}) });
      const deleteAndCount = jest.fn().mockResolvedValue(2);
      mockedDb.orm.public.Session.where.mockReturnValueOnce({ deleteAndCount });
      await AuthService.resetPassword('newPass', 'valid-token');
      expect(redis.getdel).toHaveBeenCalledWith('reset_token:valid-token');
      // Every session of the account, not only the first row `.delete()` would take.
      expect(mockedDb.orm.public.Session.where).toHaveBeenCalledWith({ userId: 'u1' });
      expect(deleteAndCount).toHaveBeenCalled();
      // Access tokens issued before the reset are refused from now on.
      expect(redis.set).toHaveBeenCalledWith('auth:revoked_before:u1', expect.any(String), 'EX', 960);
    });
  });

  // ── requestAdminMFA ──────────────────────────────────────────────────────────

  describe('requestAdminMFA', () => {
    const adminUser = { id: 'a1', authProvider: 'LOCAL', passwordHash: 'hash', role: 'ADMIN', name: 'Admin' };

    it('throws RateLimitError when the admin_login limit is exceeded', async () => {
      const { RateLimiter } = await import('@/lib/rateLimiter');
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
      expect(sendOTPEmail).toHaveBeenCalledWith('admin@test.com', expect.any(String), 'admin-mfa');
    });

    it('issues an MFA code when the admin stored provider is lowercase "local"', async () => {
      const { sendOTPEmail } = await import('./email.service');
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ ...adminUser, authProvider: lowercaseLocal }),
      });
      await AuthService.requestAdminMFA('admin@test.com', 'pass', '127.0.0.1');
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('otp:admin_mfa:'),
        expect.any(String),
        'EX',
        900,
      );
      expect(sendOTPEmail).toHaveBeenCalledWith('admin@test.com', expect.any(String), 'admin-mfa');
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

    it('throws OTP_EXPIRED with pt-BR copy when no code is stored', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      const error = await caught(AuthService.verifyAdminMFA('admin@test.com', 'pass', '123456', '127.0.0.1'));
      expect(error.code).toBe('OTP_EXPIRED');
      expect(error.userMessage).toBe('Seu código expirou. Solicite um novo.');
    });

    it('throws OTP_INVALID with pt-BR copy when the stored hash does not match the code', async () => {
      (redis.get as jest.Mock).mockResolvedValue('some-other-hash');
      const error = await caught(AuthService.verifyAdminMFA('admin@test.com', 'pass', '123456', '127.0.0.1'));
      expect(error.code).toBe('OTP_INVALID');
      expect(error.userMessage).toBe('Código incorreto. Confira e tente novamente.');
    });

    it('deletes the code key and re-throws when the verify rate limiter trips', async () => {
      const { RateLimiter } = await import('@/lib/rateLimiter');
      (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new RateLimitError());
      await expect(
        AuthService.verifyAdminMFA('admin@test.com', 'pass', '123456', '127.0.0.1'),
      ).rejects.toThrow(RateLimitError);
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:admin_mfa:'));
    });

    it('consumes the code and issues an admin-audience session without calling login()', async () => {
      const code = '123456';
      (redis.get as jest.Mock).mockResolvedValue(AuthService.hashValue(code));
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      const loginSpy = jest.spyOn(AuthService, 'login');

      const result = await AuthService.verifyAdminMFA('admin@test.com', 'pass', code, '127.0.0.1');

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp:admin_mfa:'));
      expect(loginSpy).not.toHaveBeenCalled();
      const payload = decodeJwt(result.accessToken);
      expect(payload.aud).toBe('admin');
      loginSpy.mockRestore();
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

    it('rejects a concurrent replay of the same OTP when redis.del reports 0 keys deleted', async () => {
      const code = '123456';
      (redis.get as jest.Mock).mockResolvedValue(AuthService.hashValue(code));
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      (redis.del as jest.Mock).mockResolvedValueOnce(0);

      const error = await caught(AuthService.verifyAdminMFA('admin@test.com', 'pass', code, '127.0.0.1'));
      expect(error.code).toBe('OTP_EXPIRED');
    });

    it('persists ipAddress and normalized userAgent in Session.create on verifyAdminMFA', async () => {
      const code = '123456';
      (redis.get as jest.Mock).mockResolvedValue(AuthService.hashValue(code));
      mockedDb.orm.public.User.where.mockReturnValueOnce({ first: jest.fn().mockResolvedValue(adminUser) });
      (redis.del as jest.Mock).mockResolvedValueOnce(1);

      await AuthService.verifyAdminMFA('admin@test.com', 'pass', code, '198.51.100.7', '  AdminBrowser/2.0  ');

      expect(mockedDb.orm.public.Session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          ipAddress: '198.51.100.7',
          userAgent: 'AdminBrowser/2.0',
        }),
      );
    });
  });

  // ── googleLoginOrRegister ─────────────────────────────────────────────────────

  describe('googleLoginOrRegister', () => {
    it('throws ConflictError when email belongs to a LOCAL account', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', role: 'CUSTOMER', authProvider: 'LOCAL' }),
      });
      await expect(AuthService.googleLoginOrRegister('local@test.com', 'Name')).rejects.toThrow(ConflictError);
    });

    // Test gap context (design Context):
    // Existing tests built every fixture with uppercase 'LOCAL', which was the only value
    // compared against (user.authProvider === 'LOCAL'). Writers (scripts/create-admin.ts and devSeed.ts)
    // wrote lowercase 'local'. Furthermore, no test had an ADMIN row attempting Google sign-in.
    // As a result:
    // 1) A 'local' CUSTOMER bypassed the OAUTH_CONFLICT check and minted a session.
    // 2) A 'local' ADMIN bypassed the check, and minted a JWT with role: 'ADMIN' without password/MFA.
    // 3) A 'LOCAL' ADMIN was handled as OAUTH_CONFLICT instead of being refused as an admin.
    it('throws ConflictError when email belongs to a CUSTOMER account stored as lowercase "local"', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '1', role: 'CUSTOMER', authProvider: lowercaseLocal }),
      });
      await expect(AuthService.googleLoginOrRegister('customer-local@test.com', 'Customer')).rejects.toThrow(ConflictError);
    });

    it('refuses Google sign-in for an ADMIN account stored as "local" (no token, no session)', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'admin-1', role: 'ADMIN', authProvider: lowercaseLocal, name: 'Admin User' }),
      });
      await expect(AuthService.googleLoginOrRegister('admin@test.com', 'Admin User')).rejects.toThrow(AuthenticationError);
      expect(mockedDb.orm.public.Session.create).not.toHaveBeenCalled();
    });

    it('refuses Google sign-in for an ADMIN account stored as "LOCAL" (no token, no session)', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: 'admin-2', role: 'ADMIN', authProvider: 'LOCAL', name: 'Admin User' }),
      });
      await expect(AuthService.googleLoginOrRegister('admin@test.com', 'Admin User')).rejects.toThrow(AuthenticationError);
      expect(mockedDb.orm.public.Session.create).not.toHaveBeenCalled();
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

    it('persists ipAddress and normalized/truncated userAgent in Session.create', async () => {
      mockedDb.orm.public.User.where.mockReturnValueOnce({
        first: jest.fn().mockResolvedValue({ id: '3', authProvider: 'GOOGLE', role: 'CUSTOMER', name: 'Name' }),
      });
      await AuthService.googleLoginOrRegister('existing@google.com', 'Name', {
        ipAddress: '203.0.113.50',
        userAgent: `  ${'G'.repeat(600)}  `,
      });
      expect(mockedDb.orm.public.Session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          ipAddress: '203.0.113.50',
          userAgent: 'G'.repeat(512),
        }),
      );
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


// Notices run in the background: let them settle before asserting.
const flushNotices = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('AuthService cross-provider login notices', () => {
  const asUser = (user: Record<string, unknown>) =>
    mockedDb.orm.public.User.where.mockReturnValue({ first: jest.fn().mockResolvedValue(user) });
  const googleCustomer = { id: '1', role: 'CUSTOMER', authProvider: 'GOOGLE', passwordHash: null };
  const localCustomer = { id: '2', role: 'CUSTOMER', authProvider: 'LOCAL', passwordHash: 'hash' };
  const localAdmin = { id: '3', role: 'ADMIN', authProvider: 'LOCAL', passwordHash: 'hash' };

  beforeEach(() => {
    jest.clearAllMocks();
    (NoticeLimiter.shouldSend as jest.Mock).mockResolvedValue(true);
    mockedDb.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ query: lockedAccountRows, orm: { public: { User: { where: mockedDb.orm.public.User.where, create: jest.fn() }, Session: { create: jest.fn() } } } }),
    );
  });

  it('password login on a Google account: wrong-password response plus the Google notice, once', async () => {
    asUser(googleCustomer);
    await expect(AuthService.login('g@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    await flushNotices();
    expect(NoticeLimiter.shouldSend).toHaveBeenCalledWith('google_account_password_attempt', 'g@test.com');
    expect(sendGoogleAccountNoticeEmail).toHaveBeenCalledTimes(1);
    expect(sendGoogleAccountNoticeEmail).toHaveBeenCalledWith('g@test.com');
  });

  it('sends nothing on a repeat attempt within the hour, with the same response', async () => {
    asUser(googleCustomer);
    (NoticeLimiter.shouldSend as jest.Mock).mockResolvedValue(false);
    await expect(AuthService.login('g@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    await flushNotices();
    expect(sendGoogleAccountNoticeEmail).not.toHaveBeenCalled();
  });

  it('a notice delivery failure leaves the response unchanged and is logged', async () => {
    asUser(googleCustomer);
    (sendGoogleAccountNoticeEmail as jest.Mock).mockRejectedValueOnce(new ExternalServiceError('brevo down'));
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(AuthService.login('g@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    await flushNotices();
    expect(spy).toHaveBeenCalled();
    expect(NoticeLimiter.release).toHaveBeenCalledWith('google_account_password_attempt', 'g@test.com');
    spy.mockRestore();
  });

  it('a limiter (Redis) failure also leaves the response unchanged', async () => {
    asUser(googleCustomer);
    (NoticeLimiter.shouldSend as jest.Mock).mockRejectedValueOnce(new Error('redis down'));
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(AuthService.login('g@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    spy.mockRestore();
  });

  it('a wrong password on a LOCAL customer sends no notice', async () => {
    asUser(localCustomer);
    const { comparePassword } = await import('@/lib/auth/password');
    (comparePassword as jest.Mock).mockResolvedValueOnce(false);
    await expect(AuthService.login('l@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    await flushNotices();
    expect(NoticeLimiter.shouldSend).not.toHaveBeenCalled();
  });

  it('Google on a LOCAL customer: OAUTH_CONFLICT plus the password-account notice, once', async () => {
    asUser(localCustomer);
    const err = await caught(AuthService.googleLoginOrRegister('l@test.com', 'L'));
    expect(err.code).toBe('OAUTH_CONFLICT');
    await flushNotices();
    expect(NoticeLimiter.shouldSend).toHaveBeenCalledWith('password_account_google_attempt', 'l@test.com');
    expect(sendPasswordAccountGoogleAttemptNoticeEmail).toHaveBeenCalledTimes(1);
    expect(sendPasswordAccountGoogleAttemptNoticeEmail).toHaveBeenCalledWith('l@test.com');
  });

  it('Google on a LOCAL customer: a repeat within the hour sends nothing, a send failure keeps OAUTH_CONFLICT', async () => {
    asUser(localCustomer);
    (NoticeLimiter.shouldSend as jest.Mock).mockResolvedValueOnce(false);
    expect((await caught(AuthService.googleLoginOrRegister('l@test.com', 'L'))).code).toBe('OAUTH_CONFLICT');
    await flushNotices();
    expect(sendPasswordAccountGoogleAttemptNoticeEmail).not.toHaveBeenCalled();

    (sendPasswordAccountGoogleAttemptNoticeEmail as jest.Mock).mockRejectedValueOnce(new ExternalServiceError('brevo down'));
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await caught(AuthService.googleLoginOrRegister('l@test.com', 'L'))).code).toBe('OAUTH_CONFLICT');
    await flushNotices();
    spy.mockRestore();
  });

  it('storefront password login with an ADMIN email: generic failure plus the admin alert', async () => {
    asUser(localAdmin);
    await expect(AuthService.login('a@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    await flushNotices();
    expect(NoticeLimiter.shouldSend).toHaveBeenCalledWith('admin_account_storefront_attempt', 'a@test.com');
    await flushNotices();
    expect(sendAdminStorefrontAttemptAlertEmail).toHaveBeenCalledWith('a@test.com', 'senha', expect.any(Date));
  });

  it('admin login path (allowAdmin) sends no storefront alert', async () => {
    asUser(localAdmin);
    await AuthService.login('a@test.com', 'x', '1.1.1.1', { allowAdmin: true }).catch(() => undefined);
    await flushNotices();
    expect(sendAdminStorefrontAttemptAlertEmail).not.toHaveBeenCalled();
  });

  it('Google sign-in with an ADMIN email: refused as before plus the admin alert', async () => {
    asUser(localAdmin);
    await expect(AuthService.googleLoginOrRegister('a@test.com', 'A')).rejects.toThrow(AuthenticationError);
    await flushNotices();
    expect(sendAdminStorefrontAttemptAlertEmail).toHaveBeenCalledWith('a@test.com', 'Google', expect.any(Date));
  });

  it('admin alert is limited to one per hour', async () => {
    asUser(localAdmin);
    (NoticeLimiter.shouldSend as jest.Mock).mockResolvedValue(false);
    await expect(AuthService.login('a@test.com', 'x', '1.1.1.1')).rejects.toThrow('Credenciais inválidas');
    await flushNotices();
    expect(sendAdminStorefrontAttemptAlertEmail).not.toHaveBeenCalled();
  });
});
