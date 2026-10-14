/**
 * `user-safe-error-messages` D6 — screens read a failure's user-facing
 * message and branch on its `code`, falling back to their own copy when the
 * request never got a response.
 */
import { apiErrorCode, apiErrorMessage } from './httpError';

const responseError = (data: unknown, status = 401) => ({ response: { status, data } });

describe('apiErrorCode', () => {
  it('returns the code from the response body', () => {
    expect(apiErrorCode(responseError({ error: 'Seu código expirou.', code: 'OTP_EXPIRED' }))).toBe('OTP_EXPIRED');
  });

  it.each([
    ['a network error (no response)', new Error('Network Error')],
    ['a body without a code', responseError({ error: 'x' })],
    ['a non-string code', responseError({ code: 42 })],
    ['undefined', undefined],
  ])('is undefined for %s', (_label, err) => {
    expect(apiErrorCode(err)).toBeUndefined();
  });
});

describe('apiErrorMessage', () => {
  it('returns the server\'s user-facing message', () => {
    expect(apiErrorMessage(responseError({ error: 'Credenciais inválidas', code: 'AUTHENTICATION_ERROR' }), 'fallback')).toBe(
      'Credenciais inválidas',
    );
  });

  it('falls back to the screen\'s own copy for a network error', () => {
    expect(apiErrorMessage(new Error('Network Error'), 'Erro de conexão.')).toBe('Erro de conexão.');
  });
});
