import { ConsentService, ConsentError } from './consent.service';
import type { ConsentCategories } from '@/features/consent/consent.schema';

const mockConsentLog = {
  where: jest.fn(),
  create: jest.fn(),
};

jest.mock('@/prisma/db', () => {
  return {
    db: {
      orm: {
        public: {
          ConsentLog: {
            where: (...args: unknown[]) => mockConsentLog.where(...args),
            create: (...args: unknown[]) => mockConsentLog.create(...args),
          },
        },
      },
    },
  };
});

function whereChain(result: unknown) {
  const first = jest.fn().mockResolvedValue(result);
  mockConsentLog.where.mockReturnValue({ orderBy: () => ({ first }) });
  return { first };
}

describe('ConsentService', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  describe('getConsent', () => {
    it('returns default consent when no log exists', async () => {
      whereChain(null);
      const consent = await ConsentService.getConsent('user-1');
      expect(consent.analytics).toBe(false);
    });

    it('returns the latest consent categories', async () => {
      whereChain({ categories: { analytics: true } });
      const consent = await ConsentService.getConsent('user-1');
      expect(consent.analytics).toBe(true);
    });
  });

  describe('updateConsent', () => {
    it('creates a new consent log and returns ok', async () => {
      mockConsentLog.create.mockResolvedValue({});
      
      const result = await ConsentService.updateConsent(
        'user-1',
        { analytics: true },
        { ipAddress: '127.0.0.1', userAgent: 'Jest' }
      );
      
      expect(result.ok).toBe(true);
      expect(mockConsentLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          categories: { analytics: true },
          policyVersion: '1.0',
          ipAddress: '127.0.0.1',
          userAgent: 'Jest'
        })
      );
    });

    it('returns error when validation fails', async () => {
      // Pass invalid categories schema
      const result = await ConsentService.updateConsent(
        'user-1',
        {} as unknown as ConsentCategories,
        { ipAddress: '127.0.0.1', userAgent: 'Jest' }
      );
      
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ConsentError);
      }
    });
  });
});
