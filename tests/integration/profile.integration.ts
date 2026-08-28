import { ProfileService } from '@/services/profile.service';
import { prisma } from '@/lib/prisma';
import { AuthService } from '@/services/auth.service';
import { redis } from '@/lib/redis';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';

describe('ProfileService Integration', () => {
  const testEmail = 'profile@test.com';
  let userId: string;

  beforeEach(async () => {
    await prisma.address.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
    await redis.flushdb();

    await redis.set(`register_token:mock-token`, testEmail, 'EX', 1800);
    
    const data = {
      email: testEmail,
      password: 'password123',
      name: 'Profile User',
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
    
    await AuthService.register(data, 'mock-token');
    const user = await prisma.user.findUnique({ where: { email: testEmail } });
    userId = user!.id;
  });

  describe('updatePersonalData', () => {
    it('should update user personal data', async () => {
      const updatedUser = await ProfileService.updatePersonalData(userId, {
        name: 'New Name',
        phone: '11888888888'
      });

      expect(updatedUser.name).toBe('New Name');
      expect(updatedUser.phone).toBe('11888888888');

      const dbUser = await prisma.user.findUnique({ where: { id: userId } });
      expect(dbUser?.name).toBe('New Name');
      expect(dbUser?.phone).toBe('11888888888');
    });
  });

  describe('changePassword', () => {
    it('should change password with correct old password', async () => {
      await ProfileService.changePassword(userId, 'password123', 'newPassword456');
      
      // Should be able to login with new password
      const { accessToken } = await AuthService.login(testEmail, 'newPassword456', '127.0.0.1');
      expect(accessToken).toBeDefined();
    });

    it('should throw error if old password is wrong', async () => {
      await expect(
        ProfileService.changePassword(userId, 'wrongOldPassword', 'newPassword456')
      ).rejects.toThrow(AuthorizationError);
    });
  });
});
