/**
 * `user-safe-error-messages` D3/D7 — the regression guard over the Server
 * Action exit: `toActionError` follows `apiHandler`'s disclosure rules, so an
 * action never hands a raw thrown message to the UI.
 */
import {
  ExternalServiceError,
  GENERIC_USER_MESSAGES,
  InfrastructureError,
  ServiceUnavailableError,
  ValidationError,
  AuthenticationError,
} from './errors';
import { toActionError } from './actionError';

const MARKER = 'SECRET_INTERNAL';

function loggedText(spy: jest.SpyInstance): string {
  return spy.mock.calls
    .flat()
    .map((arg) => (arg instanceof Error ? `${arg.message} ${String(arg.cause ?? '')}` : String(arg)))
    .join(' ');
}

describe('toActionError', () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it.each([
    ['ExternalServiceError', new ExternalServiceError(`Falha ${MARKER}`), 'EXTERNAL_SERVICE_ERROR'],
    ['InfrastructureError', new InfrastructureError(`${MARKER} não configurado`), 'INFRASTRUCTURE_ERROR'],
    ['ServiceUnavailableError', new ServiceUnavailableError(`redis ${MARKER}`), 'SERVICE_UNAVAILABLE'],
    ['a bare Error', new Error(`${MARKER}`), 'INTERNAL_SERVER_ERROR'],
  ])('%s → generic copy, internal text only in the log', (_name, thrown, code) => {
    const result = toActionError(thrown, 'updateAddressAction');

    expect(result).toEqual({ error: GENERIC_USER_MESSAGES[code], code });
    expect(JSON.stringify(result)).not.toContain(MARKER);
    expect(loggedText(errorSpy)).toContain(MARKER);
    expect(loggedText(errorSpy)).toContain('updateAddressAction');
  });

  it('a database driver error → INTERNAL_SERVER_ERROR, logged with its context', () => {
    const driverError = Object.assign(new Error(`duplicate key value violates unique constraint "${MARKER}"`), {
      code: '23505',
    });

    const result = toActionError(driverError, 'createAddressAction');

    expect(result).toEqual({ error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR, code: 'INTERNAL_SERVER_ERROR' });
    expect(loggedText(errorSpy)).toContain(MARKER);
    expect(loggedText(errorSpy)).toContain('createAddressAction');
  });

  it('returns a server-side failure\'s declared userMessage', () => {
    const result = toActionError(new ExternalServiceError(MARKER, { userMessage: 'Tente novamente.' }), 'x');
    expect(result).toEqual({ error: 'Tente novamente.', code: 'EXTERNAL_SERVICE_ERROR' });
  });

  it.each([
    [new ValidationError('CPF inválido'), 'VALIDATION_ERROR'],
    [new AuthenticationError('Não autenticado'), 'AUTHENTICATION_ERROR'],
  ])('a typed client error keeps its own copy and is not logged (%#)', (error, code) => {
    expect(toActionError(error, 'x')).toEqual({ error: error.message, code });
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
