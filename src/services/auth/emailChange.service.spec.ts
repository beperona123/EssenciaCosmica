/**
 * profile "Change the account e-mail": the service behind the /perfil e-mail
 * change — password check, a 6-digit code to the new address, and the swap.
 * Redis is an in-memory map and the User table an in-memory list, so each
 * case asserts what was stored and changed, not which calls were made.
 */
import crypto from 'crypto';
import {
  ApplicationError,
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from '@/lib/errors';

// ─── In-memory Redis ──────────────────────────────────────────────────────────

const mockRedisStore = new Map<string, { value: string; ttl?: number }>();
jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn(async (key: string) => mockRedisStore.get(key)?.value ?? null),
    set: jest.fn(async (key: string, value: string, mode?: string, ttl?: number) => {
      mockRedisStore.set(key, { value, ttl: mode === 'EX' ? ttl : undefined });
      return 'OK';
    }),
    del: jest.fn(async (...keys: string[]) => keys.filter((key) => mockRedisStore.delete(key)).length),
    // The clock the access-token revocation is stamped with (ioredis TIME).
    time: jest.fn(async () => [String(Math.floor(Date.now() / 1000)), '0']),
  },
}));

// ─── In-memory User table ─────────────────────────────────────────────────────

type MockUser = { id: string; email: string; passwordHash: string | null; authProvider: string; role: string; name: string };
let mockUsers: MockUser[] = [];
const mockUserUpdate = jest.fn();

function mockUserWhere(criteria: Partial<MockUser>) {
  const matches = (user: MockUser) =>
    Object.entries(criteria).every(([field, value]) => user[field as keyof MockUser] === value);
  return {
    first: jest.fn(async () => mockUsers.find(matches) ?? null),
    update: jest.fn(async (data: Partial<MockUser>) => {
      mockUserUpdate(criteria, data);
      const user = mockUsers.find(matches);
      if (user) Object.assign(user, data);
      return user ?? null;
    }),
  };
}

// ─── In-memory Session table ──────────────────────────────────────────────────

type MockSession = { id: string; userId: string; refreshTokenHash: string };
let mockSessions: MockSession[] = [];

type IdPredicate = (session: { id: { neq: (id: string) => string } }) => string;
function mockSessionWhere(criteria: Partial<MockSession>, exceptId?: string) {
  const matches = (session: MockSession) =>
    session.id !== exceptId &&
    Object.entries(criteria).every(([field, value]) => session[field as keyof MockSession] === value);
  return {
    first: jest.fn(async () => mockSessions.find(matches) ?? null),
    where: (predicate: IdPredicate) => mockSessionWhere(criteria, predicate({ id: { neq: (id) => id } })),
    deleteAndCount: jest.fn(async () => {
      const before = mockSessions.length;
      mockSessions = mockSessions.filter((session) => !matches(session));
      return before - mockSessions.length;
    }),
  };
}

jest.mock('@/prisma/db', () => {
  const orm = {
    public: {
      User: { where: (criteria: Record<string, unknown>) => mockUserWhere(criteria) },
      Session: { where: (criteria: Record<string, unknown>) => mockSessionWhere(criteria) },
    },
  };
  return {
    db: {
      orm,
      transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({ orm })),
    },
  };
});

// ─── Collaborators ────────────────────────────────────────────────────────────

const mockSendOTPEmail = jest.fn();
const mockSendExistingAccountNoticeEmail = jest.fn();
const mockSendEmailChangedNoticeEmail = jest.fn();
jest.mock('@/services/email.service', () => ({
  sendOTPEmail: (...args: unknown[]) => mockSendOTPEmail(...args),
  sendExistingAccountNoticeEmail: (...args: unknown[]) => mockSendExistingAccountNoticeEmail(...args),
  sendEmailChangedNoticeEmail: (...args: unknown[]) => mockSendEmailChangedNoticeEmail(...args),
  sendGoogleAccountNoticeEmail: jest.fn(),
}));

const mockComparePassword = jest.fn();
jest.mock('@/lib/auth/password', () => ({
  comparePassword: (...args: unknown[]) => mockComparePassword(...args),
  hashPassword: jest.fn(),
}));

const mockRateLimitCheck = jest.fn();
const mockRateLimitReset = jest.fn();
jest.mock('@/lib/rateLimiter', () => ({
  RateLimiter: {
    check: (...args: unknown[]) => mockRateLimitCheck(...args),
    reset: (...args: unknown[]) => mockRateLimitReset(...args),
  },
}));

// AuthService is pulled in for its OTP helpers; its CEP collaborator is not used here.
jest.mock('@/services/address.service', () => ({ AddressService: {} }));

import { EmailChangeService } from './emailChange.service';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const USER_ID = 'user-1';
const IP = '10.0.0.1';
const CODE_KEY = `otp:email_change:${USER_ID}`;
const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

function buyer(overrides: Partial<MockUser> = {}): MockUser {
  return { id: USER_ID, email: 'ana@example.com', passwordHash: 'hash', authProvider: 'LOCAL', role: 'CUSTOMER', name: 'Ana Souza', ...overrides };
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

function storedPending(): { codeHash: string; newEmail: string } {
  const entry = mockRedisStore.get(CODE_KEY);
  if (!entry) throw new Error('no pending e-mail change stored');
  return JSON.parse(entry.value);
}

function sentCode(): string {
  expect(mockSendOTPEmail).toHaveBeenCalledTimes(1);
  return mockSendOTPEmail.mock.calls[0][1] as string;
}

const request = (newEmail = 'nova@example.com', currentPassword = 'Senha@123') =>
  EmailChangeService.requestEmailChange(USER_ID, { currentPassword, newEmail }, IP);

const originalMockOtp = process.env.MOCK_OTP;

describe('EmailChangeService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Real random codes, so "the stored hash is the sent code's" means something.
    delete process.env.MOCK_OTP;
    mockRedisStore.clear();
    mockUsers = [buyer()];
    mockSessions = [];
    mockComparePassword.mockResolvedValue(true);
    mockRateLimitCheck.mockResolvedValue(undefined);
    mockRateLimitReset.mockResolvedValue(undefined);
    mockSendOTPEmail.mockResolvedValue(null);
    mockSendExistingAccountNoticeEmail.mockResolvedValue(undefined);
    mockSendEmailChangedNoticeEmail.mockResolvedValue(undefined);
  });

  afterAll(() => {
    process.env.MOCK_OTP = originalMockOtp;
  });

  // ── requestEmailChange ─────────────────────────────────────────────────────

  describe('requestEmailChange', () => {
    it('sends a 6-digit "email-change" code to the new address and stores only its hash, for 15 minutes', async () => {
      await request();

      const code = sentCode();
      expect(code).toMatch(/^\d{6}$/);
      expect(mockSendOTPEmail).toHaveBeenCalledWith('nova@example.com', code, 'email-change');
      expect(storedPending()).toEqual({ codeHash: sha256(code), newEmail: 'nova@example.com' });
      expect(mockRedisStore.get(CODE_KEY)?.value).not.toContain(code);
      expect(mockRedisStore.get(CODE_KEY)?.ttl).toBe(900);
      expect(mockSendExistingAccountNoticeEmail).not.toHaveBeenCalled();
    });

    it('verifies the current password against the stored hash', async () => {
      await request('nova@example.com', 'Senha@123');
      expect(mockComparePassword).toHaveBeenCalledWith('Senha@123', 'hash');
    });

    it('compares the new address trimmed and lower-cased', async () => {
      await request('  Nova@Example.COM ');
      expect(mockSendOTPEmail).toHaveBeenCalledWith('nova@example.com', expect.any(String), 'email-change');
      expect(storedPending().newEmail).toBe('nova@example.com');
    });

    it('replaces an earlier pending code: only the latest one is stored', async () => {
      await request('primeira@example.com');
      const first = sentCode();
      mockSendOTPEmail.mockClear();

      await request('segunda@example.com');
      const second = sentCode();

      expect(storedPending()).toEqual({ codeHash: sha256(second), newEmail: 'segunda@example.com' });
      if (first !== second) expect(storedPending().codeHash).not.toBe(sha256(first));
    });

    it('a wrong current password sends nothing, stores nothing, and says so', async () => {
      mockComparePassword.mockResolvedValue(false);

      const error = await caught(request());

      expect(error).toBeInstanceOf(AuthenticationError);
      expect(error.code).toBe('INVALID_CURRENT_PASSWORD');
      expect(error.userMessage).toBe('Senha atual incorreta.');
      expect(mockSendOTPEmail).not.toHaveBeenCalled();
      expect(mockSendExistingAccountNoticeEmail).not.toHaveBeenCalled();
      expect(mockRedisStore.size).toBe(0);
    });

    it('a Google account cannot change its e-mail here, and its password is never checked', async () => {
      mockUsers = [buyer({ authProvider: 'GOOGLE', passwordHash: null })];

      const error = await caught(request());

      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('EMAIL_CHANGE_NOT_ALLOWED');
      expect(mockComparePassword).not.toHaveBeenCalled();
      expect(mockSendOTPEmail).not.toHaveBeenCalled();
      expect(mockRedisStore.size).toBe(0);
    });

    it('an admin account cannot move its address here (it receives the admin MFA code)', async () => {
      mockUsers = [buyer({ role: 'ADMIN' })];

      const error = await caught(request());

      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.code).toBe('EMAIL_CHANGE_NOT_ALLOWED');
      expect(mockComparePassword).not.toHaveBeenCalled();
      expect(mockSendOTPEmail).not.toHaveBeenCalled();
      expect(mockRedisStore.size).toBe(0);
    });

    it('issuing a new code clears the wrong-code counter, so the new code is not born locked out', async () => {
      await request();
      expect(mockRateLimitReset).toHaveBeenCalledWith('email_change_verify', USER_ID);
    });

    it('a request refused before any code is issued leaves the wrong-code counter alone', async () => {
      mockComparePassword.mockResolvedValue(false);
      await caught(request());
      expect(mockRateLimitReset).not.toHaveBeenCalled();
    });

    it('a signed-in id with no account behind it is refused', async () => {
      mockUsers = [];
      await expect(request()).rejects.toThrow(NotFoundError);
      expect(mockSendOTPEmail).not.toHaveBeenCalled();
    });

    it('the current e-mail as the new one is refused, and nothing is sent', async () => {
      const error = await caught(request(' ANA@example.com'));

      expect(error).toBeInstanceOf(ValidationError);
      expect(error.userMessage).toBe('Este já é o e-mail da sua conta.');
      expect(mockSendOTPEmail).not.toHaveBeenCalled();
      expect(mockSendExistingAccountNoticeEmail).not.toHaveBeenCalled();
      expect(mockRedisStore.size).toBe(0);
    });

    it('rate-limits requests per account and per IP before the password is checked', async () => {
      mockRateLimitCheck.mockRejectedValueOnce(new RateLimitError('Muitas tentativas.'));

      await expect(request()).rejects.toThrow(RateLimitError);

      expect(mockRateLimitCheck).toHaveBeenCalledWith(
        expect.objectContaining({ prefix: 'email_change_request', identifier: USER_ID, ip: IP, identifierLimit: 5, ipLimit: 10, windowSeconds: 900 }),
      );
      expect(mockComparePassword).not.toHaveBeenCalled();
      expect(mockSendOTPEmail).not.toHaveBeenCalled();
    });

    it('rate-limits the e-mails one target address can receive', async () => {
      await request('nova@example.com');

      expect(mockRateLimitCheck).toHaveBeenCalledWith(
        expect.objectContaining({ prefix: 'email_change_target', identifier: 'nova@example.com', identifierLimit: 3, windowSeconds: 900 }),
      );
    });

    describe('when the new e-mail belongs to another account', () => {
      beforeEach(() => {
        mockUsers = [buyer(), buyer({ id: 'other', email: 'nova@example.com' })];
      });

      it('answers like a sent code, notifies that address instead, and sends no code', async () => {
        await expect(request()).resolves.toBeUndefined();

        expect(mockSendExistingAccountNoticeEmail).toHaveBeenCalledWith('nova@example.com');
        expect(mockSendOTPEmail).not.toHaveBeenCalled();
      });

      it('stores a code-shaped entry with the same TTL, so the code step behaves the same', async () => {
        await request();

        const pending = storedPending();
        expect(pending.newEmail).toBe('nova@example.com');
        expect(pending.codeHash).toMatch(/^[0-9a-f]{64}$/);
        expect(mockRedisStore.get(CODE_KEY)?.ttl).toBe(900);
      });

      it('no code completes the change', async () => {
        await request();

        for (const code of ['000000', '123456', '999999']) {
          const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, code));
          expect(error.code).toBe('OTP_INVALID');
        }
        expect(mockUserUpdate).not.toHaveBeenCalled();
        expect(mockUsers.find((user) => user.id === USER_ID)?.email).toBe('ana@example.com');
      });

      it('a Google account owner also gets the existing-account notice', async () => {
        mockUsers = [buyer(), buyer({ id: 'other', email: 'nova@example.com', authProvider: 'GOOGLE', passwordHash: null })];

        await request();

        expect(mockSendExistingAccountNoticeEmail).toHaveBeenCalledWith('nova@example.com');
        expect(mockSendOTPEmail).not.toHaveBeenCalled();
      });
    });

    it('a failed send looks the same whether it was the code or the notice', async () => {
      mockSendOTPEmail.mockRejectedValueOnce(new ExternalServiceError('Brevo 500'));
      const codeFailure = await caught(request());

      mockUsers = [buyer(), buyer({ id: 'other', email: 'nova@example.com' })];
      mockSendExistingAccountNoticeEmail.mockRejectedValueOnce(new ExternalServiceError('Brevo 500'));
      const noticeFailure = await caught(request());

      for (const failure of [codeFailure, noticeFailure]) {
        expect(failure).toBeInstanceOf(ExternalServiceError);
        expect(failure.code).toBe('EMAIL_DELIVERY_FAILED');
        expect(failure.userMessage).toBe('Não foi possível enviar o e-mail agora. Tente novamente em instantes.');
      }
    });
  });

  // ── confirmEmailChange ─────────────────────────────────────────────────────

  describe('confirmEmailChange', () => {
    async function requestAndGetCode(newEmail = 'nova@example.com'): Promise<string> {
      await request(newEmail);
      const code = sentCode();
      jest.clearAllMocks();
      return code;
    }

    it('the right code replaces the account e-mail and returns it', async () => {
      const code = await requestAndGetCode();

      await expect(EmailChangeService.confirmEmailChange(USER_ID, code)).resolves.toEqual({ email: 'nova@example.com' });

      expect(mockUserUpdate).toHaveBeenCalledWith({ id: USER_ID }, expect.objectContaining({ email: 'nova@example.com' }));
      expect(mockUsers[0].email).toBe('nova@example.com');
    });

    it('ends the account\'s other sessions, keeps this device\'s, and refuses older access tokens', async () => {
      mockSessions = [
        { id: 'this-device', userId: USER_ID, refreshTokenHash: sha256('this-refresh') },
        { id: 'intruder', userId: USER_ID, refreshTokenHash: sha256('intruder-refresh') },
        { id: 'someone-else', userId: 'other', refreshTokenHash: sha256('other-refresh') },
      ];
      const code = await requestAndGetCode();

      await EmailChangeService.confirmEmailChange(USER_ID, code, 'this-refresh');

      expect(mockSessions.map((session) => session.id)).toEqual(['this-device', 'someone-else']);
      expect(mockRedisStore.get(`auth:revoked_before:${USER_ID}`)?.ttl).toBe(960);
    });

    it('a wrong code ends no session', async () => {
      mockSessions = [{ id: 'intruder', userId: USER_ID, refreshTokenHash: sha256('intruder-refresh') }];
      await requestAndGetCode();

      await caught(EmailChangeService.confirmEmailChange(USER_ID, '000000', 'this-refresh'));

      expect(mockSessions).toHaveLength(1);
      expect(mockRedisStore.has(`auth:revoked_before:${USER_ID}`)).toBe(false);
    });

    it('notifies the previous address, naming the new one', async () => {
      const code = await requestAndGetCode();

      await EmailChangeService.confirmEmailChange(USER_ID, code);

      expect(mockSendEmailChangedNoticeEmail).toHaveBeenCalledWith('ana@example.com', 'nova@example.com');
    });

    it('a code is usable once', async () => {
      const code = await requestAndGetCode();
      await EmailChangeService.confirmEmailChange(USER_ID, code);

      expect(mockRedisStore.has(CODE_KEY)).toBe(false);
      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, code));
      expect(error.code).toBe('OTP_EXPIRED');
      expect(mockUserUpdate).toHaveBeenCalledTimes(1);
    });

    it('clears the wrong-code counter after a success', async () => {
      const code = await requestAndGetCode();
      await EmailChangeService.confirmEmailChange(USER_ID, code);
      expect(mockRateLimitReset).toHaveBeenCalledWith('email_change_verify', USER_ID);
    });

    it('a wrong code changes nothing, keeps the pending code, and says it is invalid', async () => {
      const code = await requestAndGetCode();
      const wrong = code === '111111' ? '222222' : '111111';

      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, wrong));

      expect(error).toBeInstanceOf(AuthenticationError);
      expect(error.code).toBe('OTP_INVALID');
      expect(mockUserUpdate).not.toHaveBeenCalled();
      expect(mockRedisStore.has(CODE_KEY)).toBe(true);
      expect(mockSendEmailChangedNoticeEmail).not.toHaveBeenCalled();
    });

    it('with no pending code (never sent, or expired after 15 minutes) it says the code expired', async () => {
      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, '123456'));

      expect(error).toBeInstanceOf(AuthenticationError);
      expect(error.code).toBe('OTP_EXPIRED');
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    it('a pending entry that is not ours is treated as expired and dropped', async () => {
      mockRedisStore.set(CODE_KEY, { value: 'not-json' });

      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, '123456'));

      expect(error.code).toBe('OTP_EXPIRED');
      expect(mockRedisStore.has(CODE_KEY)).toBe(false);
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    it('too many wrong codes invalidate the code: even the right one no longer works', async () => {
      const code = await requestAndGetCode();
      mockRateLimitCheck.mockRejectedValueOnce(new RateLimitError('Muitas tentativas incorretas. O código foi invalidado.'));

      await expect(EmailChangeService.confirmEmailChange(USER_ID, code)).rejects.toThrow(RateLimitError);

      expect(mockRateLimitCheck).toHaveBeenCalledWith(
        expect.objectContaining({ prefix: 'email_change_verify', identifier: USER_ID, identifierLimit: 4, windowSeconds: 900 }),
      );
      expect(mockRedisStore.has(CODE_KEY)).toBe(false);
      expect(mockUserUpdate).not.toHaveBeenCalled();
      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, code));
      expect(error.code).toBe('OTP_EXPIRED');
    });

    it('when a concurrent confirmation already consumed the code, this one changes nothing', async () => {
      const code = await requestAndGetCode();
      const { redis } = jest.requireMock('@/lib/redis') as { redis: { del: jest.Mock } };
      redis.del.mockResolvedValueOnce(0);

      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, code));

      expect(error.code).toBe('OTP_EXPIRED');
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    it('if the new address got an account meanwhile, the change is refused', async () => {
      const code = await requestAndGetCode();
      mockUsers.push(buyer({ id: 'late', email: 'nova@example.com' }));

      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, code));

      expect(error).toBeInstanceOf(ConflictError);
      expect(error.code).toBe('EMAIL_IN_USE');
      expect(mockUserUpdate).not.toHaveBeenCalled();
      expect(mockSendEmailChangedNoticeEmail).not.toHaveBeenCalled();
    });

    it('if the unique index rejects the swap (a concurrent change took the address), it is a conflict, not a 500', async () => {
      const code = await requestAndGetCode();
      mockUserUpdate.mockImplementationOnce(() => {
        throw Object.assign(new Error('duplicate key value violates unique constraint "User_email_key"'), {
          name: 'SqlQueryError',
          sqlState: '23505',
          constraint: 'User_email_key',
        });
      });

      const error = await caught(EmailChangeService.confirmEmailChange(USER_ID, code));

      expect(error).toBeInstanceOf(ConflictError);
      expect(error.code).toBe('EMAIL_IN_USE');
      expect(mockSendEmailChangedNoticeEmail).not.toHaveBeenCalled();
    });

    it('any other failure of the swap is not disguised as a conflict', async () => {
      const code = await requestAndGetCode();
      mockUserUpdate.mockImplementationOnce(() => {
        throw new Error('connection reset');
      });

      await expect(EmailChangeService.confirmEmailChange(USER_ID, code)).rejects.toThrow('connection reset');
    });

    it('a failed notice to the previous address does not undo or fail the change', async () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const code = await requestAndGetCode();
      mockSendEmailChangedNoticeEmail.mockRejectedValueOnce(new ExternalServiceError('Brevo 500'));

      await expect(EmailChangeService.confirmEmailChange(USER_ID, code)).resolves.toEqual({ email: 'nova@example.com' });

      expect(mockUsers[0].email).toBe('nova@example.com');
      errorSpy.mockRestore();
    });
  });
});
