/**
 * `enforce-profile-completeness` — `completeProfileAction` must reissue a
 * fresh `accessToken` cookie (carrying `isProfileComplete: true`) once it
 * persists cpf/phone/address, without rotating the refresh token or creating
 * a new `Session` row (design D4). `jest.setup.ts` auto-mocks this whole
 * module for component tests elsewhere, so it's undone here to exercise the
 * real implementation.
 */

jest.unmock('@/actions/profileActions');

import { decodeJwt } from 'jose';

const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
  headers: jest.fn(() => Promise.resolve(new Headers({ 'x-forwarded-for': '203.0.113.7' }))),
}));

const mockGetUserAction = jest.fn();
jest.mock('./authActions', () => ({
  getUserAction: (...args: unknown[]) => mockGetUserAction(...args),
}));

const mockUpdatePersonalData = jest.fn();
const mockCreateOrUpdateMainAddress = jest.fn();
const mockCompleteProfile = jest.fn();
const mockRequestEmailChange = jest.fn();
const mockConfirmEmailChange = jest.fn();
jest.mock('@/services/auth/emailChange.service', () => ({
  EmailChangeService: {
    requestEmailChange: (...args: unknown[]) => mockRequestEmailChange(...args),
    confirmEmailChange: (...args: unknown[]) => mockConfirmEmailChange(...args),
  },
}));
jest.mock('@/services/profile.service', () => ({
  ProfileService: {
    completeProfile: (...args: unknown[]) => mockCompleteProfile(...args),
    updatePersonalData: (...args: unknown[]) => mockUpdatePersonalData(...args),
    createOrUpdateMainAddress: (...args: unknown[]) => mockCreateOrUpdateMainAddress(...args),
    verifyCurrentPassword: (...args: unknown[]) => mockVerifyCurrentPassword(...args),
  },
}));
const mockVerifyCurrentPassword = jest.fn();

// AuthService is left unmocked so `reissueAccessToken` really signs a token —
// only its DB and Redis reads are stubbed.
const mockUserWhere = jest.fn();
const mockAddressWhere = jest.fn();
const mockSessionWhere = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        User: { where: (...args: unknown[]) => mockUserWhere(...args) },
        Address: { where: (...args: unknown[]) => mockAddressWhere(...args) },
        Session: { where: (...args: unknown[]) => mockSessionWhere(...args), create: jest.fn() },
      },
    },
  },
}));
// Token signing reads Redis's clock; no unit spec reaches a real Redis.
jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(0),
    time: jest.fn(async () => [String(Math.floor(Date.now() / 1000)), '0']),
  },
}));
/** This device's refresh session: on file unless a test ends it. */
function deviceSessionOnFile(session: { id: string } | null = { id: 's1' }) {
  mockSessionWhere.mockReturnValue({ first: jest.fn().mockResolvedValue(session) });
}

const mockAssertMatchesCep = jest.fn();
jest.mock('@/services/address.service', () => ({
  AddressService: { assertMatchesCep: (...args: unknown[]) => mockAssertMatchesCep(...args) },
}));

import { AuthenticationError, GENERIC_USER_MESSAGES, RateLimitError, ValidationError } from '@/lib/errors';
import { completeProfileAction, requestEmailChangeAction, confirmEmailChangeAction, getProfileAction, verifyCurrentPasswordAction } from './profileActions';
import { AuthorizationError } from '@/lib/errors';

// The masked shape the /completar-perfil form submits.
const VALID_DATA = {
  cpf: '111.444.777-35',
  phone: '(11) 99999-9999',
  address: {
    cep: '01000-000',
    street: 'Rua Teste',
    number: '100',
    neighborhood: 'Centro',
    city: 'São Paulo',
    state: 'SP',
  },
  agreeToTerms: true,
};

describe('completeProfileAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUserAction.mockResolvedValue({ userId: 'u1' });
    mockUpdatePersonalData.mockResolvedValue({});
    mockCreateOrUpdateMainAddress.mockResolvedValue({});
    mockCompleteProfile.mockResolvedValue({});
    // `db.orm.public.User.where(...).update(...)` (direct cpf write) and
    // `.first()` (AuthService.reissueAccessToken's own read) share this mock.
    mockUserWhere.mockReturnValue({
      update: jest.fn().mockResolvedValue({}),
      first: jest.fn().mockResolvedValue({
        id: 'u1',
        role: 'CUSTOMER',
        name: 'Buyer Test',
        authProvider: 'LOCAL',
        cpf: VALID_DATA.cpf,
        phone: VALID_DATA.phone,
      }),
    });
    // The freshly-completed profile now has an address on file.
    mockAddressWhere.mockReturnValue({ first: jest.fn().mockResolvedValue({ id: 'addr1' }) });
    // The reissue is a claim update on this device's live refresh session.
    mockCookieStore.get.mockImplementation((name: string) =>
      name === 'refreshToken' ? { name, value: 'this-device-refresh' } : undefined,
    );
    deviceSessionOnFile();
  });

  afterEach(() => {
    mockCookieStore.get.mockReset();
  });

  it('a device whose session a credential change ended meanwhile gets no fresh token (the profile is still saved)', async () => {
    deviceSessionOnFile(null);
    expect(await completeProfileAction(VALID_DATA)).toEqual({ success: true });
    expect(mockCompleteProfile).toHaveBeenCalled();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('sets a fresh accessToken cookie whose decoded payload has isProfileComplete: true', async () => {
    const result = await completeProfileAction(VALID_DATA);

    expect(result).toEqual({ success: true });
    expect(mockCookieStore.set).toHaveBeenCalledTimes(2);
    const [cookieName, token, options] = mockCookieStore.set.mock.calls[0];
    expect(cookieName).toBe('accessToken');
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax' });
    expect(mockCookieStore.set.mock.calls[1][0]).toBe('hasSession');

    const payload = decodeJwt(token as string);
    expect(payload.isProfileComplete).toBe(true);
    expect(payload.userId).toBe('u1');
  });

  it.each([
    ['an invalid CPF', { ...VALID_DATA, cpf: 'abc' }],
    ['a state that is not a UF', { ...VALID_DATA, address: { ...VALID_DATA.address, state: 'XYZW' } }],
    ['a missing street', { ...VALID_DATA, address: { ...VALID_DATA.address, street: '' } }],
  ])('rejects %s with Zod before anything is written (profileDetailsSchema)', async (_label, data) => {
    const result = await completeProfileAction(data);

    expect(result).toHaveProperty('error');
    expect(mockCompleteProfile).not.toHaveBeenCalled();
    expect(mockUpdatePersonalData).not.toHaveBeenCalled();
    expect(mockCreateOrUpdateMainAddress).not.toHaveBeenCalled();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it.each([
    ['missing agreeToTerms', (({ agreeToTerms: _omit, ...rest }) => rest)(VALID_DATA)],
    ['agreeToTerms: false', { ...VALID_DATA, agreeToTerms: false }],
  ])('rejects %s with VALIDATION_ERROR before anything is written (auth-terms-and-entry-fixes)', async (_label, data) => {
    const result = await completeProfileAction(data as typeof VALID_DATA);

    expect(result).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mockCompleteProfile).not.toHaveBeenCalled();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('does not rotate the refresh token or touch the Session row', async () => {
    await completeProfileAction(VALID_DATA);

    const refreshTokenCall = mockCookieStore.set.mock.calls.find(([name]) => name === 'refreshToken');
    expect(refreshTokenCall).toBeUndefined();
  });

  it('persists cpf, phone, and address before reissuing the token', async () => {
    await completeProfileAction(VALID_DATA);

    expect(mockCompleteProfile).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        cpf: VALID_DATA.cpf,
        phone: VALID_DATA.phone,
        cep: VALID_DATA.address.cep,
      }),
    );
  });

  it('checks the address against its CEP before writing anything (address-cep-autofill)', async () => {
    mockAssertMatchesCep.mockRejectedValueOnce(new ValidationError('O estado não corresponde ao CEP.'));

    const result = await completeProfileAction(VALID_DATA);

    expect(result).toEqual({ error: 'O estado não corresponde ao CEP.', code: 'VALIDATION_ERROR' });
    expect(mockAssertMatchesCep).toHaveBeenCalledWith(
      expect.objectContaining({ cep: '01000-000', city: 'São Paulo', state: 'SP' }),
    );
    expect(mockCompleteProfile).not.toHaveBeenCalled();
    expect(mockUpdatePersonalData).not.toHaveBeenCalled();
    expect(mockUserWhere).not.toHaveBeenCalled();
    expect(mockCreateOrUpdateMainAddress).not.toHaveBeenCalled();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  // user-facing-errors "Server Actions follow the same disclosure rules".
  it('a database driver error → generic copy and INTERNAL_SERVER_ERROR, the driver text only in the log', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCompleteProfile.mockRejectedValueOnce(
      new Error('connection terminated unexpectedly'),
    );

    const result = await completeProfileAction(VALID_DATA);

    expect(result).toEqual({ error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR, code: 'INTERNAL_SERVER_ERROR' });
    expect(JSON.stringify(errorSpy.mock.calls)).toContain('completeProfileAction');
    expect(errorSpy.mock.calls.flat().some((arg) => String(arg).includes('connection terminated unexpectedly'))).toBe(true);
    errorSpy.mockRestore();
  });

  it('returns a typed service error as its copy and code', async () => {
    mockCompleteProfile.mockRejectedValueOnce(new ValidationError('Endereço inválido'));

    const result = await completeProfileAction(VALID_DATA);

    expect(result).toEqual({ error: 'Endereço inválido', code: 'VALIDATION_ERROR' });
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('delegates profile completion to ProfileService.completeProfile and does not write through db.orm', async () => {
    const updateSpy = jest.fn();
    mockUserWhere.mockReturnValue({
      update: updateSpy,
      first: jest.fn().mockResolvedValue({
        id: 'u1',
        role: 'CUSTOMER',
        name: 'Buyer Test',
        authProvider: 'LOCAL',
        cpf: VALID_DATA.cpf,
        phone: VALID_DATA.phone,
      }),
    });

    await completeProfileAction(VALID_DATA);

    expect(mockCompleteProfile).toHaveBeenCalledTimes(1);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('a signed-out caller gets the "Não autenticado" copy, not the generic one', async () => {
    mockGetUserAction.mockResolvedValueOnce(null);

    expect(await completeProfileAction(VALID_DATA)).toEqual({ error: 'Não autenticado', code: 'AUTHENTICATION_ERROR' });
  });
});

describe('requestEmailChangeAction', () => {
  const INPUT = { currentPassword: 'Senha@123', newEmail: 'nova@example.com' };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUserAction.mockResolvedValue({ userId: 'u1' });
    mockRequestEmailChange.mockResolvedValue(undefined);
  });

  it('passes the signed-in user, the input and the client IP to the service', async () => {
    expect(await requestEmailChangeAction(INPUT)).toEqual({ success: true });
    expect(mockRequestEmailChange).toHaveBeenCalledWith('u1', INPUT, '203.0.113.7');
  });

  it('takes the user from the session, never from the input', async () => {
    await requestEmailChangeAction({ ...INPUT, userId: 'someone-else' } as typeof INPUT);
    expect(mockRequestEmailChange.mock.calls[0][0]).toBe('u1');
    expect(mockRequestEmailChange.mock.calls[0][1]).toEqual(INPUT);
  });

  it('a signed-out caller gets "Não autenticado" and the service is not reached', async () => {
    mockGetUserAction.mockResolvedValueOnce(null);
    expect(await requestEmailChangeAction(INPUT)).toEqual({ error: 'Não autenticado', code: 'AUTHENTICATION_ERROR' });
    expect(mockRequestEmailChange).not.toHaveBeenCalled();
  });

  it.each([
    ['a malformed e-mail', { ...INPUT, newEmail: 'nao-e-email' }],
    ['an empty password', { ...INPUT, currentPassword: '' }],
    ['a missing e-mail', { currentPassword: 'Senha@123' }],
    ['a non-object payload', null],
  ])('rejects %s with a validation error before the service', async (_label, data) => {
    const result = await requestEmailChangeAction(data as typeof INPUT);
    expect(result).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mockRequestEmailChange).not.toHaveBeenCalled();
  });

  it('returns a typed service error as its copy and code', async () => {
    mockRequestEmailChange.mockRejectedValueOnce(new AuthenticationError('Senha atual incorreta.', 'INVALID_CURRENT_PASSWORD'));
    expect(await requestEmailChangeAction(INPUT)).toEqual({ error: 'Senha atual incorreta.', code: 'INVALID_CURRENT_PASSWORD' });
  });

  it('returns a rate-limit error as its copy and code', async () => {
    mockRequestEmailChange.mockRejectedValueOnce(new RateLimitError('Muitas tentativas.'));
    expect(await requestEmailChangeAction(INPUT)).toEqual({ error: 'Muitas tentativas.', code: 'TOO_MANY_REQUESTS' });
  });

  it('an untyped failure becomes generic copy', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRequestEmailChange.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.5:5432'));
    expect(await requestEmailChangeAction(INPUT)).toEqual({ error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR, code: 'INTERNAL_SERVER_ERROR' });
    errorSpy.mockRestore();
  });
});

describe('confirmEmailChangeAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUserAction.mockResolvedValue({ userId: 'u1' });
    mockConfirmEmailChange.mockResolvedValue({ email: 'nova@example.com' });
    mockCookieStore.get.mockImplementation((name: string) =>
      name === 'refreshToken' ? { name, value: 'this-device-refresh' } : undefined,
    );
    // AuthService.reissueAccessToken's own read of the account.
    mockUserWhere.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'u1', role: 'CUSTOMER', name: 'Buyer Test', authProvider: 'LOCAL', cpf: null, phone: null }),
    });
    mockAddressWhere.mockReturnValue({ first: jest.fn().mockResolvedValue(null) });
    deviceSessionOnFile();
  });

  afterEach(() => {
    mockCookieStore.get.mockReset();
  });

  it('a device the change kept no session for gets no fresh access cookie', async () => {
    deviceSessionOnFile(null);
    expect(await confirmEmailChangeAction({ code: '123456' })).toEqual({ success: true, email: 'nova@example.com' });
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('confirms with the signed-in user, the code and this device\'s refresh token, and returns the new e-mail', async () => {
    expect(await confirmEmailChangeAction({ code: '123456' })).toEqual({ success: true, email: 'nova@example.com' });
    // The device's own refresh session is the one the change keeps.
    expect(mockConfirmEmailChange).toHaveBeenCalledWith('u1', '123456', 'this-device-refresh');
  });

  it('keeps the buyer signed in: a fresh access cookie, the refresh cookie untouched', async () => {
    await confirmEmailChangeAction({ code: '123456' });
    // Every access token issued before the change is refused, this device's too.
    expect(mockCookieStore.set).toHaveBeenCalledTimes(2);
    expect(mockCookieStore.set).toHaveBeenCalledWith('accessToken', expect.any(String), expect.objectContaining({ httpOnly: true, maxAge: 900 }));
    expect(mockCookieStore.set).toHaveBeenCalledWith('hasSession', '1', expect.objectContaining({ httpOnly: false, path: '/' }));
    expect(mockCookieStore.delete).not.toHaveBeenCalled();
  });

  it('a fresh cookie that cannot be issued after the change committed still reports the change as done', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockUserWhere.mockReturnValue({ first: jest.fn().mockRejectedValue(new Error('db down')) });
    // The e-mail did change: saying it failed would send the buyer to retry a spent code.
    expect(await confirmEmailChangeAction({ code: '123456' })).toEqual({ success: true, email: 'nova@example.com' });
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('a refused code reissues no cookie', async () => {
    mockConfirmEmailChange.mockRejectedValueOnce(new AuthorizationError('Código inválido.', 'OTP_INVALID'));
    await confirmEmailChangeAction({ code: '123456' });
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it('a signed-out caller gets "Não autenticado"', async () => {
    mockGetUserAction.mockResolvedValueOnce(null);
    expect(await confirmEmailChangeAction({ code: '123456' })).toEqual({ error: 'Não autenticado', code: 'AUTHENTICATION_ERROR' });
    expect(mockConfirmEmailChange).not.toHaveBeenCalled();
  });

  it.each([['short', '12345'], ['letters', 'abcdef'], ['too long', '1234567'], ['empty', '']])(
    'rejects a %s code before the service',
    async (_label, code) => {
      expect(await confirmEmailChangeAction({ code })).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(mockConfirmEmailChange).not.toHaveBeenCalled();
    },
  );

  it('returns a typed service error as its copy and code', async () => {
    mockConfirmEmailChange.mockRejectedValueOnce(new AuthenticationError('Código incorreto. Confira e tente novamente.', 'OTP_INVALID'));
    expect(await confirmEmailChangeAction({ code: '123456' })).toEqual({
      error: 'Código incorreto. Confira e tente novamente.',
      code: 'OTP_INVALID',
    });
  });
});

describe('getProfileAction', () => {
  it('returns re-masked CPF when user has stored digits', async () => {
    mockGetUserAction.mockResolvedValueOnce({ userId: 'u1' });
    mockUserWhere.mockReturnValueOnce({
      first: jest.fn().mockResolvedValue({
        id: 'u1',
        name: 'Maria Silva',
        email: 'maria@example.com',
        phone: '11999999999',
        cpf: '52998224725',
      }),
    });

    const result = await getProfileAction();

    expect(result).toEqual({
      data: {
        firstName: 'Maria',
        lastName: 'Silva',
        email: 'maria@example.com',
        phone: '11999999999',
        cpf: '529.982.247-25',
      },
    });
  });
});

// profile-security-password-flow S1: step 1 checks the password on the server.
describe('verifyCurrentPasswordAction', () => {
  beforeEach(() => {
    mockVerifyCurrentPassword.mockReset();
    mockGetUserAction.mockResolvedValue({ userId: 'u1' });
  });

  it('checks the password for the signed-in user with the client IP', async () => {
    mockVerifyCurrentPassword.mockResolvedValueOnce(undefined);
    expect(await verifyCurrentPasswordAction('Certa123!')).toEqual({ success: true });
    expect(mockVerifyCurrentPassword).toHaveBeenCalledWith('u1', 'Certa123!', '203.0.113.7');
  });

  it('a wrong password comes back as its pt-BR copy', async () => {
    mockVerifyCurrentPassword.mockRejectedValueOnce(new AuthorizationError('Senha atual incorreta'));
    expect(await verifyCurrentPasswordAction('Errada1!')).toMatchObject({ error: 'Senha atual incorreta' });
  });

  it('too many attempts come back as the rate-limit copy', async () => {
    mockVerifyCurrentPassword.mockRejectedValueOnce(new RateLimitError('Muitas tentativas.'));
    expect(await verifyCurrentPasswordAction('x')).toEqual({ error: 'Muitas tentativas.', code: 'TOO_MANY_REQUESTS' });
  });

  it('an empty password never reaches the service', async () => {
    expect(await verifyCurrentPasswordAction('')).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mockVerifyCurrentPassword).not.toHaveBeenCalled();
  });
});
