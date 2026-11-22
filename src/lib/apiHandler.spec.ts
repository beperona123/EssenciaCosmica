/**
 * `user-safe-error-messages` D2/D7 — the regression guard over the HTTP exit.
 * Every server-side failure (and anything untyped) reaches the client as
 * generic pt-BR copy, its internal message only in the server log; client
 * errors keep their own copy; `details` leave only on validation failures.
 */

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers = new Headers();
    constructor(body: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import { NextResponse } from 'next/server';
import {
  AuthenticationError,
  ConflictError,
  ExternalServiceError,
  GENERIC_USER_MESSAGES,
  InfrastructureError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from './errors';
import { apiHandler } from './apiHandler';

const MARKER = 'SECRET_INTERNAL';

const request = {
  method: 'POST',
  url: 'http://localhost/api/test',
  headers: { get: () => null },
} as unknown as Parameters<ReturnType<typeof apiHandler>>[0];

async function respond(thrown: unknown) {
  const handler = apiHandler(async () => {
    throw thrown;
  });
  const res = (await handler(request)) as unknown as { status: number; body: Record<string, unknown> };
  return res;
}

function loggedText(spy: jest.SpyInstance): string {
  return spy.mock.calls
    .flat()
    .map((arg) => (arg instanceof Error ? `${arg.message} ${String(arg.cause ?? '')}` : String(arg)))
    .join(' ');
}

describe('apiHandler error disclosure', () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it.each([
    ['ExternalServiceError', new ExternalServiceError(`Failed to send email: ${MARKER}`), 502, 'EXTERNAL_SERVICE_ERROR'],
    ['InfrastructureError', new InfrastructureError(`${MARKER}_API_KEY ausente`), 500, 'INFRASTRUCTURE_ERROR'],
    ['ServiceUnavailableError', new ServiceUnavailableError(`redis ${MARKER}`), 503, 'SERVICE_UNAVAILABLE'],
    ['a bare Error', new Error(`relation "${MARKER}" does not exist`), 500, 'INTERNAL_SERVER_ERROR'],
    ['a thrown string', `${MARKER} string`, 500, 'INTERNAL_SERVER_ERROR'],
  ])('%s → generic copy, status kept, internal text only in the log', async (_name, thrown, status, code) => {
    const res = await respond(thrown);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: GENERIC_USER_MESSAGES[code], code });
    expect(JSON.stringify(res.body)).not.toContain(MARKER);
    expect(loggedText(errorSpy)).toContain(MARKER);
    expect(loggedText(errorSpy)).toContain('/api/test');
  });

  it('refuses an oversized JSON body with 413 before the route runs (fix-api-abuse-limits)', async () => {
    const route = jest.fn();
    const handler = apiHandler(route);
    const oversized = {
      method: 'POST',
      url: 'http://localhost/api/orders',
      headers: { get: (name: string) => (name === 'content-length' ? String(2 * 1024 * 1024) : null) },
    } as unknown as Parameters<typeof handler>[0];

    const res = (await handler(oversized)) as unknown as { status: number; body: Record<string, unknown> };

    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ code: 'REQUEST_TOO_LARGE' });
    expect(route).not.toHaveBeenCalled();
  });

  it('logs the path without its query string, so secrets passed there never reach the log', async () => {
    const handler = apiHandler(async () => {
      throw new ExternalServiceError('Falha ao contatar a Dados Jah.');
    });
    const withSecret = { method: 'GET', url: 'http://localhost/api/cron/nfe-reconcile?secret=S3CR3T' } as unknown as Parameters<
      typeof handler
    >[0];

    await handler(withSecret);

    expect(loggedText(errorSpy)).toContain('GET /api/cron/nfe-reconcile');
    expect(loggedText(errorSpy)).not.toContain('S3CR3T');
  });

  it('logs the cause of a server-side failure', async () => {
    await respond(new ExternalServiceError('Falha ao contatar a SuperFrete.', { cause: new Error(`fetch ${MARKER}`) }));
    expect(loggedText(errorSpy)).toContain(MARKER);
  });

  it('logs redacted provider context (provider, operation, status, body) and never sends it to the client', async () => {
    const thrown = new ExternalServiceError('Dados Jah recusou a emissão da NF-e.', {
      provider: {
        provider: 'DadosJah',
        operation: 'emitNfe',
        status: 422,
        body: JSON.stringify({ rejeicao: 'IE destinatario invalida', accessToken: 'SUPER_SECRET_JWT' }),
      },
    });

    const res = await respond(thrown);

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: GENERIC_USER_MESSAGES.EXTERNAL_SERVICE_ERROR,
      code: 'EXTERNAL_SERVICE_ERROR',
    });
    expect(JSON.stringify(res.body)).not.toContain('IE destinatario invalida');

    const serializedLog = JSON.stringify(errorSpy.mock.calls);
    expect(serializedLog).toContain('DadosJah');
    expect(serializedLog).toContain('emitNfe');
    expect(serializedLog).toContain('422');
    expect(serializedLog).toContain('IE destinatario invalida');
    expect(serializedLog).not.toContain('SUPER_SECRET_JWT');
    expect(serializedLog).toContain('[REDACTED]');
  });

  it('returns a server-side failure\'s declared userMessage', async () => {
    const res = await respond(
      new ServiceUnavailableError(`redis ${MARKER}`, { userMessage: 'Não foi possível reservar o estoque agora. Tente novamente.' }),
    );
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: 'Não foi possível reservar o estoque agora. Tente novamente.',
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('a server-side error with an unknown code falls back to the internal-error copy', async () => {
    const res = await respond(new ExternalServiceError(MARKER, { code: 'SOMETHING_NEW' }));
    expect(res.body).toEqual({ error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR, code: 'SOMETHING_NEW' });
  });

  it.each([
    [new AuthenticationError('Credenciais inválidas'), 401],
    [new NotFoundError('Pedido não encontrado.'), 404],
    [new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT'), 409],
  ])('a client error keeps its own copy and is not logged (%#)', async (error, status) => {
    const res = await respond(error);
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: error.message, code: error.code });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('details are sent for a ValidationError', async () => {
    const res = await respond(new ValidationError('Dados inválidos.', { fields: { email: ['E-mail inválido'] } }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'Dados inválidos.',
      code: 'VALIDATION_ERROR',
      details: { fields: { email: ['E-mail inválido'] } },
    });
  });

  it('details are dropped for any other error', async () => {
    class DetailedConflict extends ConflictError {
      constructor() {
        super('Conflito.', 'CONFLICT_ERROR');
        this.details = { issues: [MARKER] };
      }
    }
    const res = await respond(new DetailedConflict());
    expect(res.body).toEqual({ error: 'Conflito.', code: 'CONFLICT_ERROR' });
  });

  describe('personal-data-cache-policy headers', () => {
    it.each([
      '/api/orders',
      '/api/orders/order-1',
      '/api/orders/quote',
      '/api/cart/reservations',
      '/api/auth/login',
      '/api/auth/refresh',
    ])('sets Cache-Control: private, no-store on %s', async (url) => {
      const handler = apiHandler(async () => {
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });
      const req = { method: 'GET', url: `http://localhost${url}` } as unknown as Parameters<typeof handler>[0];
      const res = (await handler(req)) as unknown as { headers: Headers };
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    });

    it('does not set Cache-Control: private, no-store on public routes like /api/products', async () => {
      const handler = apiHandler(async () => {
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });
      const req = { method: 'GET', url: 'http://localhost/api/products' } as unknown as Parameters<typeof handler>[0];
      const res = (await handler(req)) as unknown as { headers: Headers };
      expect(res.headers.get('Cache-Control')).toBeNull();
    });
  });
});
