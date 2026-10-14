import { saveConsentAction } from './save-consent.action';
import { ConsentService } from '@/services/consent/consent.service';
import { err, ok } from '@/lib/result';
import { ApplicationError, GENERIC_USER_MESSAGES } from '@/lib/errors';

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

  it('returns the typed error\'s user-facing message and code when the service refuses', async () => {
    (ConsentService.updateConsent as jest.Mock).mockResolvedValue(
      err(new ApplicationError('Categorias de consentimento inválidas', 'CONSENT_ERROR', 400, { issues: [] })),
    );

    const result = await saveConsentAction({ analytics: true });

    expect(result).toEqual({ success: false, error: 'Categorias de consentimento inválidas', code: 'CONSENT_ERROR' });
  });

  it('a database driver error → generic copy, the driver text only in the log', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    (ConsentService.updateConsent as jest.Mock).mockRejectedValue(new Error('connection terminated: ConsentLog'));

    const result = await saveConsentAction({ analytics: true });

    expect(result).toEqual({
      success: false,
      error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
    });
    expect(errorSpy.mock.calls.flat().some((arg) => String(arg).includes('ConsentLog'))).toBe(true);
    errorSpy.mockRestore();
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
