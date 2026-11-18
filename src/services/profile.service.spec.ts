import { CURRENT_TERMS_VERSION } from '@/lib/legal/termsVersion';
import { ProfileService } from './profile.service';
import { db } from '@/prisma/db';
import { NotFoundError } from '@/lib/errors';

jest.mock('@/lib/redis', () => ({
  redis: {},
}));

jest.mock('@/prisma/db', () => ({
  db: {
    transaction: jest.fn(),
    orm: {
      public: {
        User: { where: jest.fn() },
        Address: { where: jest.fn(), create: jest.fn() },
      },
    },
  },
}));

describe('ProfileService', () => {
  const mockTx = {
    orm: {
      public: {
        User: { where: jest.fn() },
        Address: { where: jest.fn(), create: jest.fn() },
      },
    },
  };

  const VALID_INPUT = {
    agreeToTerms: true as const,
    cpf: '529.982.247-25',
    phone: '(11) 98765-4321',
    cep: '01310-100',
    street: 'Avenida Paulista',
    number: '1000',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (db.transaction as jest.Mock).mockImplementation(async (callback: (tx: typeof mockTx) => Promise<unknown>) => {
      return callback(mockTx);
    });
  });

  describe('completeProfile', () => {
    it('normalizes the CPF to 11 digits and updates phone, cpf, and address in one transaction', async () => {
      const userUpdateMock = jest.fn().mockResolvedValue({});
      mockTx.orm.public.User.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'u1' }),
        update: userUpdateMock,
      });

      const addressUpdateMock = jest.fn().mockResolvedValue({});
      mockTx.orm.public.Address.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'addr-existing' }),
        update: addressUpdateMock,
      });

      await ProfileService.completeProfile('u1', VALID_INPUT);

      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(userUpdateMock).toHaveBeenCalledWith({
        phone: '(11) 98765-4321',
        cpf: '52998224725',
        // auth-terms-and-entry-fixes: the acceptance is recorded in the same write.
        termsAcceptedAt: expect.any(Date),
        termsVersion: CURRENT_TERMS_VERSION,
      });
      expect(addressUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          cep: '01310-100',
          street: 'Avenida Paulista',
          number: '1000',
          district: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP',
        }),
      );
    });

    it('creates a main address when none exists', async () => {
      mockTx.orm.public.User.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'u1' }),
        update: jest.fn().mockResolvedValue({}),
      });

      mockTx.orm.public.Address.where.mockReturnValue({
        first: jest.fn().mockResolvedValue(null),
      });
      const addressCreateMock = jest.fn().mockResolvedValue({});
      mockTx.orm.public.Address.create = addressCreateMock;

      await ProfileService.completeProfile('u1', VALID_INPUT);

      expect(addressCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u1',
          isMain: true,
          cep: '01310-100',
          district: 'Bela Vista',
        }),
      );
    });

    it('throws NotFoundError if the user is not found', async () => {
      mockTx.orm.public.User.where.mockReturnValue({
        first: jest.fn().mockResolvedValue(null),
      });

      await expect(ProfileService.completeProfile('u-missing', VALID_INPUT)).rejects.toThrow(NotFoundError);
    });
  });
});
