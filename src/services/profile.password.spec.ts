import { ProfileService } from './profile.service';
import { db } from '@/prisma/db';
import { AuthorizationError, ValidationError } from '@/lib/errors';
import { RateLimiter } from '@/lib/rateLimiter';
import { comparePassword, hashPassword } from '@/lib/auth/password';
import { revokeAccessTokensIssuedBefore } from '@/lib/auth/jwt';
import { AuthService } from '@/services/auth.service';

// profile-security-password-flow S1/S2: the current password is checked when
// leaving step 1 (rate-limited like login) and a new password equal to it is refused.
jest.mock('@/prisma/db', () => {
  const orm = { public: { User: { where: jest.fn() } } };
  return { db: { orm, transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ orm })) } };
});
jest.mock('@/lib/auth/jwt', () => ({ revokeAccessTokensIssuedBefore: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/auth.service', () => ({
  AuthService: { deleteOtherSessions: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('@/lib/rateLimiter', () => ({
  RateLimiter: { check: jest.fn().mockResolvedValue(undefined), reset: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('@/lib/auth/password', () => ({
  comparePassword: jest.fn(),
  hashPassword: jest.fn().mockResolvedValue('new-hash'),
}));

const mockWhere = db.orm.public.User.where as jest.Mock;
const mockCompare = comparePassword as jest.Mock;
const mockUpdate = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  jest.clearAllMocks();
  mockWhere.mockReturnValue({ first: jest.fn().mockResolvedValue({ id: 'u1', passwordHash: 'old-hash' }), update: mockUpdate });
});

describe('ProfileService.verifyCurrentPassword', () => {
  it('accepts the right password and clears the attempt counter', async () => {
    mockCompare.mockResolvedValue(true);
    await expect(ProfileService.verifyCurrentPassword('u1', 'Certa123!', '203.0.113.7')).resolves.toBeUndefined();
    expect(RateLimiter.check).toHaveBeenCalledWith(expect.objectContaining({ prefix: 'password_verify', identifier: 'u1', ip: '203.0.113.7' }));
    // The user's counter only: the IP counter expires on its own (auth "Abuse rate limiting").
    expect(RateLimiter.reset).toHaveBeenCalledWith('password_verify', 'u1');
  });

  it('refuses a wrong password with an auth error', async () => {
    mockCompare.mockResolvedValue(false);
    await expect(ProfileService.verifyCurrentPassword('u1', 'Errada1!', '203.0.113.7')).rejects.toBeInstanceOf(AuthorizationError);
    expect(RateLimiter.reset).not.toHaveBeenCalled();
  });

  it('is rate-limited like login: a blocked check never reaches the password compare', async () => {
    (RateLimiter.check as jest.Mock).mockRejectedValueOnce(new Error('rate limited'));
    await expect(ProfileService.verifyCurrentPassword('u1', 'x', '203.0.113.7')).rejects.toThrow('rate limited');
    expect(mockCompare).not.toHaveBeenCalled();
  });
});

describe('ProfileService.changePassword', () => {
  it('refuses a new password equal to the current one, in pt-BR', async () => {
    mockCompare.mockResolvedValue(true);
    await expect(ProfileService.changePassword('u1', 'Mesma123!', 'Mesma123!')).rejects.toThrow(
      new ValidationError('A nova senha precisa ser diferente da atual.'),
    );
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(AuthService.deleteOtherSessions).not.toHaveBeenCalled();
    expect(revokeAccessTokensIssuedBefore).not.toHaveBeenCalled();
  });

  it('changes a different new password', async () => {
    mockCompare.mockImplementation(async (raw: string) => raw === 'Antiga123!');
    await ProfileService.changePassword('u1', 'Antiga123!', 'Nova12345!');
    expect(hashPassword).toHaveBeenCalledWith('Nova12345!');
    expect(mockUpdate).toHaveBeenCalledWith({ passwordHash: 'new-hash' });
  });

  it('ends every other session in the same transaction, keeping this device\'s, then refuses older access tokens', async () => {
    mockCompare.mockImplementation(async (raw: string) => raw === 'Antiga123!');
    await ProfileService.changePassword('u1', 'Antiga123!', 'Nova12345!', 'this-device-refresh');
    expect(db.transaction).toHaveBeenCalled();
    expect(AuthService.deleteOtherSessions).toHaveBeenCalledWith('u1', 'this-device-refresh', expect.anything());
    expect(revokeAccessTokensIssuedBefore).toHaveBeenCalledWith('u1');
  });
});
