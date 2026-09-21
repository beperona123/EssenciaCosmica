import { saveConsentAction } from './save-consent.action';
import { ConsentService, ConsentError } from '@/services/consent/consent.service';
import { err, ok } from '@/lib/result';

jest.mock('@/services/consent/consent.service');
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {},
    },
  },
}));
jest.mock('@/actions/authActions');
jest.mock('next/headers', () => ({
  headers: jest.fn().mockResolvedValue({
    get: jest.fn().mockReturnValue('mock-user-agent'),
  }),
}));
jest.mock('@/lib/getClientIp', () => ({
  getClientIp: jest.fn().mockReturnValue('127.0.0.1'),
}));

import { getUserAction } from '@/actions/authActions';

describe('saveConsentAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getUserAction as jest.Mock).mockResolvedValue({ userId: 'user-1' });
  });

  it('saves consent and returns success', async () => {
    (ConsentService.updateConsent as jest.Mock).mockResolvedValue(ok(undefined));

    const result = await saveConsentAction({ analytics: true });

    expect(result.success).toBe(true);
    expect(ConsentService.updateConsent).toHaveBeenCalled();
  });

  it('returns error when service fails', async () => {
    (ConsentService.updateConsent as jest.Mock).mockResolvedValue(err({ message: 'error' }));

    const result = await saveConsentAction({ analytics: true });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('error');
    }
  });

  it('returns error if user is not authenticated', async () => {
    (getUserAction as jest.Mock).mockResolvedValue(null);

    const result = await saveConsentAction({ analytics: true });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('Usuário não autenticado');
    }
  });
});
