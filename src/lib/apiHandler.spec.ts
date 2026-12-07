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
import vm from 'node:vm';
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
import { apiHandler, resetRefusedCallThrottleForTests } from './apiHandler';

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

  describe('refused webhook and cron calls (fix-webhook-ignore-logging)', () => {
    const AUTH_MESSAGE = 'Assinatura ausente ou inválida.';
    const FAKE_CPF = '529.982.247-25';
    const FAKE_EMAIL = 'ana.fake@example.com';
    const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlLWZha2U';
    const BODY_MARKER = 'RAW_BODY_MARKER';
    const BODY = JSON.stringify({ marker: BODY_MARKER, taxId: FAKE_CPF, email: FAKE_EMAIL, token: FAKE_JWT });
    const WINDOW_MS = 60_000;
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      jest.useFakeTimers({ now: new Date('2026-11-25T12:00:00Z') });
      resetRefusedCallThrottleForTests();
      warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      jest.useRealTimers();
    });

    function requestTo(url: string, headers: Record<string, string> = {}, method = 'POST') {
      return {
        method,
        url,
        headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
        text: async () => BODY,
        json: async () => JSON.parse(BODY),
      } as unknown as Parameters<ReturnType<typeof apiHandler>>[0];
    }

    async function refuse(url: string, headers: Record<string, string> = {}, thrown: unknown = new AuthenticationError(AUTH_MESSAGE)) {
      const handler = apiHandler(async () => {
        throw thrown;
      });
      return (await handler(requestTo(url, headers))) as unknown as { status: number; body: Record<string, unknown> };
    }

    function lines(): string[] {
      return warnSpy.mock.calls.map((call) => call.map(String).join(' '));
    }

    it('the stubbed request really carries a CPF, an e-mail and a JWT in its body', async () => {
      const req = requestTo('http://localhost/api/webhooks/x');
      const text = await req.text();

      for (const value of [FAKE_CPF, FAKE_EMAIL, FAKE_JWT, BODY_MARKER]) expect(text).toContain(value);
      expect(await req.json()).toMatchObject({ taxId: FAKE_CPF, email: FAKE_EMAIL, token: FAKE_JWT });
    });

    it.each([
      ['a webhook, with the secret in its query', 'http://localhost/api/webhooks/x?token=SECRET', '/api/webhooks/x'],
      ['a cron route', 'http://localhost/api/cron/y', '/api/cron/y'],
    ])('a 401 on %s writes one warning with the path, status and reason code, response unchanged', async (_label, url, path) => {
      const res = await refuse(url);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: AUTH_MESSAGE, code: 'AUTHENTICATION_ERROR' });
      expect(lines()).toHaveLength(1);
      expect(lines()[0]).toContain(path);
      expect(lines()[0]).toContain('401');
      expect(lines()[0]).toContain('reason=AUTHENTICATION_ERROR');
      expect(lines()[0]).not.toContain(AUTH_MESSAGE);
      expect(lines()[0]).not.toContain('SECRET');
      expect(lines()[0]).not.toContain('?');
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('logs the typed log-only reason, never the message, and the response stays identical', async () => {
      const plain = await refuse('http://localhost/api/webhooks/x');
      resetRefusedCallThrottleForTests();
      const withReason = await refuse(
        'http://localhost/api/webhooks/x',
        {},
        new AuthenticationError('message that must not be logged', 'AUTHENTICATION_ERROR', 'secret-mismatch'),
      );

      expect(lines()).toHaveLength(2);
      expect(lines()[1]).toContain('reason=secret-mismatch');
      expect(lines()[1]).not.toContain('must not be logged');
      expect(withReason.status).toBe(plain.status);
      expect(withReason.body).toEqual({ error: 'message that must not be logged', code: 'AUTHENTICATION_ERROR' });
      expect(JSON.stringify(withReason)).not.toContain('secret-mismatch');
    });

    it('a 401 on an admin route writes no warning', async () => {
      const res = await refuse('http://localhost/api/admin/z');

      expect(res.status).toBe(401);
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it.each([
      ['400', new ValidationError('Dados inválidos.'), 400],
      ['404', new NotFoundError('Pedido não encontrado.'), 404],
    ])('another client error on a webhook path (%s) writes no warning here, whatever the request carries', async (_label, thrown, status) => {
      const res = await refuse(
        'http://localhost/api/webhooks/x?token=SECRET',
        { authorization: 'Bearer abc123def', 'x-signature': 'sig_fake_9876' },
        thrown,
      );

      expect(res.status).toBe(status);
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('the line never carries a header, the body or personal data, and is the same for any payload', async () => {
      const plain = await refuse('http://localhost/api/webhooks/x');
      resetRefusedCallThrottleForTests();
      const loaded = await refuse('http://localhost/api/webhooks/x?token=SECRET&cpf=529.982.247-25', {
        authorization: 'Bearer abc123def',
        'x-signature': 'sig_fake_9876',
        'x-webhook-secret': 'hook_secret_fake',
        cookie: `session=${FAKE_EMAIL}`,
        'content-type': 'application/json',
      });

      expect(loaded).toEqual(plain);
      expect(lines()).toHaveLength(2);
      expect(lines()[1]).toBe(lines()[0]);
      const logged = lines().join('\n');
      for (const value of ['abc123def', 'sig_fake_9876', 'hook_secret_fake', FAKE_EMAIL, FAKE_CPF, FAKE_JWT, BODY_MARKER, 'SECRET']) {
        expect(logged).not.toContain(value);
      }
    });

    it('a log that throws never changes the response, and leaves one constant fallback line', async () => {
      warnSpy.mockImplementation(() => {
        throw new Error('stdout closed');
      });

      const res = await refuse('http://localhost/api/cron/y');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: AUTH_MESSAGE, code: 'AUTHENTICATION_ERROR' });
      expect(errorSpy.mock.calls).toEqual([['[Log] failed to write a warning']]);
    });

    describe('throttle: one line per method, path and reason per minute', () => {
      it('logs the first refusal, holds back the repeats, and the next window carries the count', async () => {
        const first = await refuse('http://localhost/api/cron/y');
        for (let i = 0; i < 5; i++) {
          jest.advanceTimersByTime(1_000);
          const repeat = await refuse('http://localhost/api/cron/y');
          expect(repeat).toEqual(first);
        }

        expect(lines()).toHaveLength(1);
        expect(lines()[0]).not.toContain('suppressed');

        jest.advanceTimersByTime(WINDOW_MS);
        await refuse('http://localhost/api/cron/y');

        expect(lines()).toHaveLength(2);
        expect(lines()[1]).toContain('suppressed=5');

        jest.advanceTimersByTime(WINDOW_MS);
        await refuse('http://localhost/api/cron/y');

        expect(lines()).toHaveLength(3);
        expect(lines()[2]).not.toContain('suppressed');
      });

      it('distinct reasons, paths and methods on the same endpoint never hide each other', async () => {
        const url = 'http://localhost/api/webhooks/x';
        await refuse(url, {}, new AuthenticationError(AUTH_MESSAGE, 'AUTHENTICATION_ERROR', 'secret-mismatch'));
        await refuse(url, {}, new AuthenticationError(AUTH_MESSAGE, 'AUTHENTICATION_ERROR', 'signature-mismatch'));
        await refuse('http://localhost/api/webhooks/other', {}, new AuthenticationError(AUTH_MESSAGE, 'AUTHENTICATION_ERROR', 'secret-mismatch'));
        const handler = apiHandler(async () => {
          throw new AuthenticationError(AUTH_MESSAGE, 'AUTHENTICATION_ERROR', 'secret-mismatch');
        });
        await handler(requestTo(url, {}, 'GET'));

        expect(lines()).toHaveLength(4);
        // And a repeat of any of them is held back.
        await refuse(url, {}, new AuthenticationError(AUTH_MESSAGE, 'AUTHENTICATION_ERROR', 'signature-mismatch'));
        expect(lines()).toHaveLength(4);
      });

      it('a flood of distinct paths stays bounded: a capped number of lines, then one shared overflow key', async () => {
        for (let i = 0; i < 300; i++) await refuse(`http://localhost/api/cron/path-${i}`);

        // The cap of tracked keys (100, one of them the shared overflow key) bounds the lines per window.
        expect(lines().length).toBeLessThanOrEqual(100);
        expect(lines().length).toBeGreaterThan(1);

        jest.advanceTimersByTime(WINDOW_MS);
        await refuse('http://localhost/api/cron/path-0');

        expect(lines()[lines().length - 1]).toContain('path-0');
      });
    });
  });

  describe('malformed JSON body mapping (fix-api-malformed-json-400)', () => {
    it('maps a SyntaxError from req.json() to 400 VALIDATION_ERROR with pt-BR copy and does not log a server error', async () => {
      const handler = apiHandler(async (req) => {
        await req.json();
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });
      const malformedReq = {
        method: 'POST',
        url: 'http://localhost/api/orders',
        headers: { get: () => null },
        json: async () => {
          throw new SyntaxError('Expected double-quoted property name in JSON');
        },
      } as unknown as Parameters<typeof handler>[0];

      const res = (await handler(malformedReq)) as unknown as { status: number; body: Record<string, unknown> };

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: 'Corpo da requisição inválido.',
        code: 'VALIDATION_ERROR',
      });
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('keeps a SyntaxError thrown by application code (not req.json()) as 500 INTERNAL_SERVER_ERROR and logs it', async () => {
      const handler = apiHandler(async () => {
        JSON.parse('{not-from-req-json');
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });

      const res = (await handler(request)) as unknown as { status: number; body: Record<string, unknown> };

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR,
        code: 'INTERNAL_SERVER_ERROR',
      });
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it('lets routes that handle req.json().catch(() => null) keep their own validation message', async () => {
      const handler = apiHandler(async (req) => {
        const body = await req.json().catch(() => null);
        if (body === null) {
          throw new ValidationError('Payload próprio inválido.');
        }
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });
      const malformedReq = {
        method: 'PUT',
        url: 'http://localhost/api/cart/reservations',
        headers: { get: () => null },
        json: async () => {
          throw new SyntaxError('Unexpected end of JSON input');
        },
      } as unknown as Parameters<typeof handler>[0];

      const res = (await handler(malformedReq)) as unknown as { status: number; body: Record<string, unknown> };

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: 'Payload próprio inválido.',
        code: 'VALIDATION_ERROR',
      });
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('maps a cross-realm SyntaxError from req.json() to 400 VALIDATION_ERROR without logging a server error', async () => {
      const handler = apiHandler(async (req) => {
        await req.json();
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });
      const crossRealmSyntaxError = vm.runInNewContext('new SyntaxError("Unexpected token")');
      const malformedReq = {
        method: 'POST',
        url: 'http://localhost/api/orders',
        headers: { get: () => null },
        json: async () => {
          throw crossRealmSyntaxError;
        },
      } as unknown as Parameters<typeof handler>[0];

      const res = (await handler(malformedReq)) as unknown as { status: number; body: Record<string, unknown> };

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: 'Corpo da requisição inválido.',
        code: 'VALIDATION_ERROR',
      });
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('keeps non-SyntaxError failures from req.json() (e.g. TypeError) as 500 and logs them', async () => {
      const handler = apiHandler(async (req) => {
        await req.json();
        return (NextResponse.json({ ok: true }) as unknown) as NextResponse;
      });
      const disturbedReq = {
        method: 'POST',
        url: 'http://localhost/api/orders',
        headers: { get: () => null },
        json: async () => {
          throw new TypeError('Body is unusable');
        },
      } as unknown as Parameters<typeof handler>[0];

      const res = (await handler(disturbedReq)) as unknown as { status: number; body: Record<string, unknown> };

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR,
        code: 'INTERNAL_SERVER_ERROR',
      });
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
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

  describe('api-request-origin (CSRF)', () => {
    const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

    beforeEach(() => {
      process.env.NEXT_PUBLIC_APP_URL = 'https://lojaessenciacosmica.com.br';
    });

    afterEach(() => {
      if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    });

    function makeReq(method: string, path: string, headers: Record<string, string> = {}) {
      const normalized = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
      return {
        method,
        url: `https://lojaessenciacosmica.com.br${path}`,
        headers: { get: (name: string) => normalized[name.toLowerCase()] ?? null },
      } as unknown as Parameters<ReturnType<typeof apiHandler>>[0];
    }

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('refuses %s from staging subdomain Origin with 403 ORIGIN_REFUSED', async (method) => {
      const route = jest.fn(async () => (NextResponse.json({ ok: true }) as unknown) as NextResponse);
      const handler = apiHandler(route);

      const res = (await handler(makeReq(method, '/api/orders', { Origin: 'https://staging.lojaessenciacosmica.com.br' }))) as unknown as {
        status: number;
        body: Record<string, unknown>;
      };

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'ORIGIN_REFUSED' });
      expect(route).not.toHaveBeenCalled();
    });

    it.each(['cross-site', 'same-site'])('refuses mutating request with Sec-Fetch-Site: %s', async (secFetchSite) => {
      const route = jest.fn(async () => (NextResponse.json({ ok: true }) as unknown) as NextResponse);
      const handler = apiHandler(route);

      const res = (await handler(makeReq('POST', '/api/orders', { 'Sec-Fetch-Site': secFetchSite }))) as unknown as {
        status: number;
        body: Record<string, unknown>;
      };

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'ORIGIN_REFUSED' });
      expect(route).not.toHaveBeenCalled();
    });

    it('allows mutating request from the store own origin and Sec-Fetch-Site: same-origin', async () => {
      const route = jest.fn(async () => (NextResponse.json({ ok: true }) as unknown) as NextResponse);
      const handler = apiHandler(route);

      const res = (await handler(
        makeReq('POST', '/api/orders', {
          Origin: 'https://lojaessenciacosmica.com.br',
          'Sec-Fetch-Site': 'same-origin',
        }),
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(route).toHaveBeenCalledTimes(1);
    });

    it('allows server-to-server mutating request with neither Origin nor Sec-Fetch-Site', async () => {
      const route = jest.fn(async () => (NextResponse.json({ ok: true }) as unknown) as NextResponse);
      const handler = apiHandler(route);

      const res = (await handler(makeReq('POST', '/api/orders'))) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(route).toHaveBeenCalledTimes(1);
    });

    it('allows GET requests even with a foreign Origin or cross-site Sec-Fetch-Site', async () => {
      const route = jest.fn(async () => (NextResponse.json({ ok: true }) as unknown) as NextResponse);
      const handler = apiHandler(route);

      const res = (await handler(
        makeReq('GET', '/api/products', {
          Origin: 'https://evil.example',
          'Sec-Fetch-Site': 'cross-site',
        }),
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(route).toHaveBeenCalledTimes(1);
    });

    it.each(['/api/webhooks/payment-confirmation', '/api/cron/nfe-reconcile'])(
      'exempts secret-authenticated route %s from Origin/Sec-Fetch-Site checks',
      async (path) => {
        const route = jest.fn(async () => (NextResponse.json({ ok: true }) as unknown) as NextResponse);
        const handler = apiHandler(route);

        const res = (await handler(
          makeReq('POST', path, {
            Origin: 'https://provider.example',
            'Sec-Fetch-Site': 'cross-site',
          }),
        )) as unknown as { status: number };

        expect(res.status).toBe(200);
        expect(route).toHaveBeenCalledTimes(1);
      },
    );
  });
});
