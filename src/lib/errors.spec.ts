/**
 * `user-safe-error-messages` D1 — every `ApplicationError` carries two
 * messages: `message` (server log) and `userMessage` (the only text a client
 * may see). Client-error classes are written for the user, so both match;
 * server-side classes keep `message` internal and opt in to safe copy.
 */
import {
  ApplicationError,
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  ExternalServiceError,
  GENERIC_USER_MESSAGES,
  InfrastructureError,
  logServerError,
  NotFoundError,
  PriceChangedError,
  providerFailure,
  RateLimitError,
  ServiceUnavailableError,
   toClientError,
  ValidationError,
  withUserMessages,
} from './errors';

describe('ApplicationError userMessage', () => {
  it.each([
    ['ValidationError', new ValidationError('CEP inválido.')],
    ['AuthenticationError', new AuthenticationError('Credenciais inválidas')],
    ['AuthorizationError', new AuthorizationError('Acesso Negado')],
    ['NotFoundError', new NotFoundError('Pedido não encontrado.')],
    ['ConflictError', new ConflictError('E-mail já em uso.', 'EMAIL_TAKEN')],
    ['RateLimitError', new RateLimitError('Muitas tentativas.')],
  ])('%s exposes its message as the user-facing message', (_name, error) => {
    expect(error.userMessage).toBe(error.message);
  });

  it('a subclass outside this module with a 4xx status is a client error too', () => {
    class CustomClientError extends ApplicationError {
      constructor() {
        super('Categorias inválidas', 'CUSTOM_ERROR', 400);
      }
    }
    expect(new CustomClientError().userMessage).toBe('Categorias inválidas');
  });

  it.each([
    ['ExternalServiceError', new ExternalServiceError('Failed to send email: Conta existente')],
    ['InfrastructureError', new InfrastructureError('SUPERFRETE_TOKEN ausente')],
    ['ServiceUnavailableError', new ServiceUnavailableError('redis ECONNREFUSED')],
  ])('%s keeps its message internal by default', (_name, error) => {
    expect(error.userMessage).toBeUndefined();
  });

  it.each([
    ['ExternalServiceError', new ExternalServiceError('internal', { userMessage: 'Tente novamente.' })],
    ['InfrastructureError', new InfrastructureError('internal', { userMessage: 'Tente novamente.' })],
    ['ServiceUnavailableError', new ServiceUnavailableError('internal', { userMessage: 'Tente novamente.' })],
  ])('%s accepts an explicit safe userMessage', (_name, error) => {
    expect(error.userMessage).toBe('Tente novamente.');
    expect(error.message).toBe('internal');
  });

  it('ExternalServiceError accepts a specific code and a cause', () => {
    const cause = new Error('brevo 500');
    const error = new ExternalServiceError('internal', { code: 'EMAIL_DELIVERY_FAILED', cause });
    expect(error.code).toBe('EMAIL_DELIVERY_FAILED');
    expect(error.statusCode).toBe(502);
    expect(error.cause).toBe(cause);
  });

  it('AuthenticationError and AuthorizationError accept a specific code', () => {
    const expired = new AuthenticationError('Seu código expirou. Solicite um novo.', 'OTP_EXPIRED');
    expect(expired.code).toBe('OTP_EXPIRED');
    expect(expired.statusCode).toBe(401);
    expect(expired.userMessage).toBe('Seu código expirou. Solicite um novo.');

    const stale = new AuthorizationError('Recomece o cadastro.', 'REGISTRATION_NOT_AUTHORIZED');
    expect(stale.code).toBe('REGISTRATION_NOT_AUTHORIZED');
    expect(stale.statusCode).toBe(403);
  });

  it('AuthenticationError carries a log-only reason that no client response ever serialises (fix-webhook-ignore-logging)', () => {
    const refused = new AuthenticationError('Assinatura ausente ou inválida.', 'AUTHENTICATION_ERROR', 'secret-mismatch');

    expect(refused.logReason).toBe('secret-mismatch');
    expect(refused.code).toBe('AUTHENTICATION_ERROR');
    expect(new AuthenticationError().logReason).toBeUndefined();

    const plain = toClientError(new AuthenticationError('Assinatura ausente ou inválida.'));
    const withReason = toClientError(refused);
    expect(withReason).toEqual(plain);
    expect(JSON.stringify(withReason)).not.toContain('secret-mismatch');
  });

  it('auth errors keep their class codes by default', () => {
    expect(new AuthenticationError().code).toBe('AUTHENTICATION_ERROR');
    expect(new AuthorizationError().code).toBe('AUTHORIZATION_ERROR');
  });
});

describe('withUserMessages', () => {
  it('gives a server-side failure the copy for its code', async () => {
    const error = await withUserMessages(Promise.reject(new ExternalServiceError('Falha ao contatar a AbacatePay.')), {
      EXTERNAL_SERVICE_ERROR: 'Não foi possível gerar o Pix agora.',
    }).catch((e) => e);

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect(error.userMessage).toBe('Não foi possível gerar o Pix agora.');
    expect(error.message).toBe('Falha ao contatar a AbacatePay.');
  });

  it('leaves a code with no entry on the generic copy', async () => {
    const error = await withUserMessages(Promise.reject(new InfrastructureError('ABACATEPAY_API_KEY ausente')), {
      EXTERNAL_SERVICE_ERROR: 'x',
    }).catch((e) => e);
    expect(error.userMessage).toBeUndefined();
  });

  it('never overrides a declared userMessage or a client error\'s copy', async () => {
    const declared = await withUserMessages(
      Promise.reject(new ExternalServiceError('internal', { code: 'EMAIL_DELIVERY_FAILED', userMessage: 'Tente novamente.' })),
      { EMAIL_DELIVERY_FAILED: 'x' },
    ).catch((e) => e);
    expect(declared.userMessage).toBe('Tente novamente.');

    const conflict = await withUserMessages(Promise.reject(new ConflictError('NF-e já autorizada.')), { CONFLICT_ERROR: 'x' }).catch(
      (e) => e,
    );
    expect(conflict.userMessage).toBe('NF-e já autorizada.');
  });

  it('passes a value through', async () => {
    await expect(withUserMessages(Promise.resolve(42), {})).resolves.toBe(42);
  });
});

describe('GENERIC_USER_MESSAGES', () => {
  it.each(['EXTERNAL_SERVICE_ERROR', 'INFRASTRUCTURE_ERROR', 'SERVICE_UNAVAILABLE', 'INTERNAL_SERVER_ERROR'])(
    'has pt-BR copy for %s',
    (code) => {
      expect(GENERIC_USER_MESSAGES[code]).toEqual(expect.stringMatching(/\S/));
    },
  );
});

describe('ExternalServiceError provider context & providerFailure', () => {
  it('stores structured provider context and never exposes it in toClientError', async () => {
    const longBody = 'x'.repeat(2500);
    const res = {
      ok: false,
      status: 422,
      text: async () => longBody,
    };

    const err = await providerFailure('DadosJah', 'emitNfe', res, {
      message: 'Dados Jah recusou a emissão da NF-e.',
    });

    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.statusCode).toBe(502);
    expect(err.provider).toEqual({
      provider: 'DadosJah',
      operation: 'emitNfe',
      status: 422,
      body: 'x'.repeat(2000),
    });

    const client = toClientError(err);
    expect(client.status).toBe(502);
    expect(client.body).toEqual({
      error: GENERIC_USER_MESSAGES.EXTERNAL_SERVICE_ERROR,
      code: 'EXTERNAL_SERVICE_ERROR',
    });
    expect(JSON.stringify(client.body)).not.toContain('DadosJah');
    expect(JSON.stringify(client.body)).not.toContain('emitNfe');
  });

  it('captures network/throw cause in provider context when no HTTP response exists', async () => {
    const cause = new Error('connect ETIMEDOUT');
    const err = await providerFailure('SuperFrete', 'calculateShipping', cause, {
      message: 'Falha ao contatar a SuperFrete.',
    });

    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.cause).toBe(cause);
    expect(err.provider).toEqual({
      provider: 'SuperFrete',
      operation: 'calculateShipping',
      cause,
    });
  });

  describe('logServerError', () => {
    let consoleSpy: jest.SpyInstance;

    beforeEach(() => {
      consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      consoleSpy.mockRestore();
    });

    it('calls console.error once, output free of sensitive fixture values while keeping diagnostic fields', () => {
      class SqlQueryError extends Error {
        code = 'P2002';
        sqlState = '23505';
        constraint = 'User_cpf_key';
        table = 'User';
        column = 'cpf';
        detail = 'Key (cpf)=(52998224725) already exists.';
        cause?: unknown;
      }
      const prismaErr = new SqlQueryError('Unique constraint failed on the fields: (`cpf`)');
      prismaErr.cause = {
        name: 'error',
        code: '23505',
        table: 'User',
        constraint: 'User_cpf_key',
        detail: 'Key (cpf)=(52998224725) already exists.',
        message: 'duplicate key value violates unique constraint "User_cpf_key" for ana@exemplo.com.br',
      };

      logServerError('API Error', 'POST /api/profile', prismaErr);

      expect(consoleSpy).toHaveBeenCalledTimes(1);
      const [header, serialized] = consoleSpy.mock.calls[0];
      const combined = `${header} ${JSON.stringify(serialized)}`;

      expect(header).toContain('[API Error] POST /api/profile');
      expect(combined).not.toContain('52998224725');
      expect(combined).not.toContain('ana@exemplo.com.br');
      expect(combined).toContain('User_cpf_key');
      expect(combined).toContain('User');
      expect(combined).toContain('23505');
      expect(combined).toContain('P2002');
    });
  });
});


describe('PriceChangedError (fix-cart-reprices-after-batch-launch)', () => {
  it('is a 409 PRICE_CHANGED with the pt-BR message, and the client body carries the refreshed quote', () => {
    const error = new PriceChangedError({ total: 130 });
    const { status, body, isServerSide } = toClientError(error);

    expect(status).toBe(409);
    expect(isServerSide).toBe(false);
    expect(body).toEqual({
      error: 'O preço mudou. Confira o novo total antes de pagar.',
      code: 'PRICE_CHANGED',
      details: { quote: { total: 130 } },
    });
  });

  it('other client errors still never expose details (only validation errors and this one do)', () => {
    const { body } = toClientError(new ConflictError('E-mail já em uso.', 'EMAIL_TAKEN'));
    expect(body).toEqual({ error: 'E-mail já em uso.', code: 'EMAIL_TAKEN' });
  });
});
