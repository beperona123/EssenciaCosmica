import { ProfileService } from './profile.service';
import { db } from '@/prisma/db';
import { AuthorizationError, ValidationError } from '@/lib/errors';
import { RateLimiter } from '@/lib/rateLimiter';
import { comparePassword, hashPassword } from '@/lib/auth/password';

// profile-security-password-flow S1/S2: the current password is checked when
// leaving step 1 (rate-limited like login) and a new password equal to it is refused.
jest.mock('@/prisma/db', () => ({
  db: { orm: { public: { User: { where: jest.fn() } } } },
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
    expect(RateLimiter.reset).toHaveBeenCalledWith('password_verify', 'u1', '203.0.113.7');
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
  });

  it('changes a different new password', async () => {
    mockCompare.mockImplementation(async (raw: string) => raw === 'Antiga123!');
    await ProfileService.changePassword('u1', 'Antiga123!', 'Nova12345!');
    expect(hashPassword).toHaveBeenCalledWith('Nova12345!');
    expect(mockUpdate).toHaveBeenCalledWith({ passwordHash: 'new-hash' });
  });
});
