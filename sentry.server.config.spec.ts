/**
 * @jest-environment node
 *
 * `error-monitoring` — the server SDK is started from the real `@sentry/nextjs`
 * (no mock) with an in-memory transport, so nothing leaves the process: it only
 * runs in staging and production with a DSN, runs once, and what it would send
 * carries no personal data.
 */
import * as Sentry from '@sentry/nextjs';
import { serializeEnvelope, type Envelope } from '@sentry/core';
import { reportError } from '@/lib/monitoring/reportError';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { initServerMonitoring } from './sentry.server.config';

const DSN = 'https://k@example.test/1';

// Every init adds process listeners (the SDK never removes them); the stale ones ignore events once their client is closed.
process.setMaxListeners(100);

type Sent = Envelope[];

function memoryTransport(sent: Sent) {
  return () => ({
    send: async (envelope: Envelope) => {
      sent.push(envelope);
      return {};
    },
    flush: async () => true,
  });
}

function itemTypes(sent: Sent): string[] {
  return sent.flatMap(([, items]) => items.map(([header]) => String(header.type)));
}

async function reset(): Promise<void> {
  await Sentry.close();
  for (const scope of [Sentry.getGlobalScope(), Sentry.getIsolationScope(), Sentry.getCurrentScope()]) {
    scope.clearBreadcrumbs();
    scope.setUser(null);
  }
  Sentry.getCurrentScope().setClient(undefined);
}

describe('initServerMonitoring', () => {
  afterEach(reset);

  it.each([
    ['dev', { APP_ENV: 'dev' }],
    ['test', { APP_ENV: 'test' }],
    ['staging without a DSN', { APP_ENV: 'staging' }],
    ['production without a DSN', { APP_ENV: 'production' }],
    ['dev even with a DSN (refused at boot, ignored here)', { APP_ENV: 'dev', SENTRY_DSN: DSN }],
    ['no tier', { SENTRY_DSN: DSN }],
  ])('does not start the SDK in %s', (_name, env) => {
    expect(initServerMonitoring(env)).toBe(false);
    expect(Sentry.getClient()).toBeUndefined();
  });

  it.each(['staging', 'production'])('starts the SDK once in %s with a DSN', (tier) => {
    const sent: Sent = [];
    const env = { APP_ENV: tier, SENTRY_DSN: DSN };

    expect(initServerMonitoring(env, { transport: memoryTransport(sent) })).toBe(true);
    const client = Sentry.getClient();
    expect(client).toBeDefined();
    expect(client?.getOptions().environment).toBe(tier);

    expect(initServerMonitoring(env, { transport: memoryTransport(sent) })).toBe(false);
    expect(Sentry.getClient()).toBe(client);
  });

  it('keeps tracing sampled at zero and turns off the integrations that collect on their own', () => {
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport([]) });

    const options = Sentry.getClient()?.getOptions();
    const names = options?.integrations.map((integration) => integration.name) ?? [];
    // A sampler that always answers 0: the env rate and an incoming sampled trace both lose to it.
    expect(typeof options?.tracesSampler).toBe('function');
    expect(resolvedOptions().spotlight).toBe(false);
    expect(options?.debug).toBe(false);
    expect(options?.sendClientReports).toBe(false);
    // Outbound URL breadcrumbs and trace headers to third parties, console output, locals, sessions.
    for (const off of ['Console', 'Http', 'NodeFetch', 'LocalVariablesAsync', 'LocalVariables', 'ProcessSession', 'Postgres', 'Redis']) {
      expect(names).not.toContain(off);
    }
    // What a crash report needs.
    for (const on of ['LinkedErrors', 'Dedupe', 'OnUncaughtException', 'OnUnhandledRejection', 'RequestData']) {
      expect(names).toContain(on);
    }
  });

  it('survives an SDK that cannot start: reports false and never leaks the DSN into the log', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const secretDsn = 'https://secretkey@example.test/1';

    const started = initServerMonitoring(
      { APP_ENV: 'production', SENTRY_DSN: secretDsn },
      {
        transport: () => {
          throw new Error(`cannot open ${secretDsn}`);
        },
      },
    );

    expect(started).toBe(false);
    expect(error.mock.calls.flat().join(' ')).not.toContain('secretkey');
    error.mockRestore();
  });
});

describe('what the server SDK sends (real SDK, in-memory transport)', () => {
  const cpf = '123.456.789-09';
  const email = 'maria.silva@example.com';
  const phone = '+55 (11) 91234-5678';
  const ipv4 = '203.0.113.42';
  const ipv6 = '2001:db8:85a3::8a2e:370:7334';
  const cookie = 'sessionid=Zm9vYmFyc2VjcmV0Y29va2ll';
  const authorization = 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzZWNyZXQiOiJ4In0.c2lnbmF0dXJl';
  const personal = [cpf, '12345678909', email, phone, '91234-5678', ipv4, ipv6, 'Zm9vYmFyc2VjcmV0Y29va2ll', 'eyJhbGciOiJIUzI1NiJ9', 'c2lnbmF0dXJl'];

  afterEach(reset);

  async function captureWithPersonalData(sent: Sent): Promise<void> {
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport(sent) });
    Sentry.addBreadcrumb({ category: 'app', message: `cliente ${email} cpf ${cpf}`, data: { ip: ipv6, cookie, phone } });
    Sentry.withScope((scope) => {
      scope.setUser({ id: '42', email, ip_address: ipv4, username: 'maria' });
      scope.setExtra('documento', cpf);
      scope.setContext('cliente', { phone, ip: ipv4, authorization });
      scope.setTag('cliente', email);
      scope.setSDKProcessingMetadata({
        normalizedRequest: {
          url: `https://loja.test/pedido?email=${email}&cpf=${cpf}`,
          method: 'POST',
          headers: { cookie, authorization, 'x-forwarded-for': ipv4, 'x-real-ip': ipv6 },
          cookies: { sessionid: cookie },
          query_string: `email=${email}`,
          data: { cpf, email, phone },
        },
      });
      const error = new Error(`falha ao cobrar ${email} (cpf ${cpf}) de ${ipv4}`, {
        cause: new Error(`telefone ${phone} ip ${ipv6} cookie ${cookie} ${authorization}`),
      });
      reportError(error, { surface: 'render', where: 'render /pedido/[id]' });
    });
    await Sentry.flush(2000);
  }

  it('sends one error event and none of the personal data, in any envelope field', async () => {
    const sent: Sent = [];

    await captureWithPersonalData(sent);

    const wire = sent.map((envelope) => serializeEnvelope(envelope)).join('\n');
    expect(itemTypes(sent)).toEqual(['event']);
    for (const value of personal) expect(wire).not.toContain(value);
  });

  it('gives the event a valid id and no hostname, only the internal user id, and no request cookies or headers', async () => {
    const sent: Sent = [];

    await captureWithPersonalData(sent);

    const [event] = sent.flatMap(([, items]) => items.map(([, payload]) => payload as Record<string, unknown>));
    expect(String(event.event_id)).toMatch(/^[0-9a-f]{32}$/);
    expect(event.server_name).toBeUndefined();
    // Only the internal id survives (scrub.ts), never e-mail, name or IP.
    expect(event.user).toEqual({ id: '42' });
    expect(JSON.stringify(event.request ?? {})).not.toMatch(/cookie|authorization|x-forwarded-for|query_string/i);
    expect(event.tags).toMatchObject({ surface: 'render' });
  });

  it('sends no transaction, span, session or client-report envelope', async () => {
    const sent: Sent = [];

    await captureWithPersonalData(sent);
    await Sentry.close();

    const types = itemTypes(sent);
    for (const forbidden of ['transaction', 'span', 'session', 'sessions', 'client_report', 'log', 'metric']) {
      expect(types).not.toContain(forbidden);
    }
  });
});

function events(sent: Sent): Record<string, unknown>[] {
  return sent.flatMap(([, items]) => items.filter(([header]) => header.type === 'event').map(([, payload]) => payload as Record<string, unknown>));
}

/** Next's router-server registers its own `uncaughtException` listener; with none, the SDK would exit the process. */
const nextLikeListener = () => undefined;
/** `process.emit` has no overload for `uncaughtException`; the plain emitter view does. */
const emitter: NodeJS.EventEmitter = process;

/** The options the SDK resolved, read as plain data: `spotlight` is not on the public type. */
function resolvedOptions(): Record<string, unknown> {
  return { ...Sentry.getClient()?.getOptions() };
}

describe('what the process-level listeners may report (real SDK, in-memory transport)', () => {
  beforeEach(() => {
    process.on('uncaughtException', nextLikeListener);
  });
  afterEach(async () => {
    process.off('uncaughtException', nextLikeListener);
    await reset();
  });

  function start(sent: Sent): void {
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport(sent) });
  }

  const expected: [string, () => unknown][] = [
    ['a validation error (400)', () => new ValidationError('CPF invalido')],
    ['a not found error (404)', () => new NotFoundError('Pedido')],
    ['a Next redirect', () => Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' })],
    ['a Next not found', () => Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })],
    ['a hanging promise rejection', () => Object.assign(new Error('hanging'), { digest: 'HANGING_PROMISE_REJECTION' })],
  ];

  it.each(expected)('does not report %s that escapes as an unhandled rejection', async (_name, make) => {
    const sent: Sent = [];
    start(sent);

    process.emit('unhandledRejection', make(), Promise.resolve());
    await Sentry.flush(2000);

    expect(events(sent)).toEqual([]);
  });

  it.each(expected)('does not report %s that escapes as an uncaught exception', async (_name, make) => {
    const sent: Sent = [];
    start(sent);

    emitter.emit('uncaughtException', make(), 'uncaughtException');
    await Sentry.flush(2000);

    expect(events(sent)).toEqual([]);
  });

  it('still reports an unexpected unhandled rejection, once and scrubbed', async () => {
    const sent: Sent = [];
    start(sent);

    process.emit('unhandledRejection', new Error('falha para maria@example.com'), Promise.resolve());
    await Sentry.flush(2000);

    expect(events(sent)).toHaveLength(1);
    expect(serializeEnvelope(sent[0])).not.toContain('maria@example.com');
  });

  it('still reports an unexpected uncaught exception, without exiting while another listener exists', async () => {
    const sent: Sent = [];
    const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    start(sent);

    emitter.emit('uncaughtException', new Error('boom'), 'uncaughtException');
    await Sentry.flush(2000);

    expect(events(sent)).toHaveLength(1);
    expect(exit).not.toHaveBeenCalled();
    exit.mockRestore();
  });

  it('does not print the raw rejection reason: Next logs it, and its own logger redacts', async () => {
    const printed = [jest.spyOn(console, 'error'), jest.spyOn(console, 'warn'), jest.spyOn(console, 'log')].map((spy) =>
      spy.mockImplementation(() => undefined),
    );
    const write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    start([]);

    process.emit('unhandledRejection', new Error('falha para maria@example.com cpf 123.456.789-09'), Promise.resolve());
    await Sentry.flush(2000);

    const output = [...printed.flatMap((spy) => spy.mock.calls), ...write.mock.calls].flat().join(' ');
    expect(output).not.toContain('maria@example.com');
    expect(output).not.toContain('123.456.789-09');
    for (const spy of [...printed, write]) spy.mockRestore();
  });
});

describe('what the SDK reads from the environment on its own (real SDK, in-memory transport)', () => {
  const NAMES = ['SENTRY_TRACES_SAMPLE_RATE', 'SENTRY_SPOTLIGHT', 'SENTRY_DEBUG'] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const name of NAMES) saved[name] = process.env[name];
    process.env.SENTRY_TRACES_SAMPLE_RATE = '1';
    process.env.SENTRY_SPOTLIGHT = 'true';
    process.env.SENTRY_DEBUG = 'true';
  });
  afterEach(async () => {
    for (const name of NAMES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    await reset();
  });

  it('keeps spotlight and debug off, and tracing out of the default integrations', () => {
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport([]) });

    const options = Sentry.getClient()?.getOptions();
    const names = options?.integrations.map((integration) => integration.name) ?? [];
    expect(resolvedOptions().spotlight).toBe(false);
    expect(options?.debug).toBe(false);
    for (const traced of ['Postgres', 'Redis', 'Http', 'NodeFetch', 'Connect', 'Mysql', 'Mongo', 'GraphQL']) {
      expect(names).not.toContain(traced);
    }
  });

  it('sends only the error event, never a transaction or a span, even with a sample rate of 1', async () => {
    const sent: Sent = [];
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport(sent) });

    Sentry.startSpan({ name: 'GET /pedido/[id]', op: 'http.server' }, () => {
      Sentry.startSpan({ name: 'select', op: 'db.query' }, () => undefined);
      reportError(new Error('boom'), { surface: 'render', where: 'render /pedido/[id]' });
    });
    await Sentry.flush(2000);
    await Sentry.close();

    expect(itemTypes(sent)).toEqual(['event']);
  });

  it('ignores a sampled decision inherited from an incoming trace header', async () => {
    const sent: Sent = [];
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport(sent) });

    Sentry.continueTrace({ sentryTrace: '0123456789abcdef0123456789abcdef-0123456789abcdef-1', baggage: undefined }, () => {
      Sentry.startSpan({ name: 'GET /pedido/[id]', op: 'http.server' }, () => undefined);
    });
    await Sentry.flush(2000);
    await Sentry.close();

    expect(itemTypes(sent)).toEqual([]);
  });
});

describe('server tracing & tunnel wiring (error-monitoring Decisions 2 and 3)', () => {
  beforeEach(async () => {
    await reset();
    Sentry.getIsolationScope().setClient(undefined);
    Sentry.getGlobalScope().setClient(undefined);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await reset();
    Sentry.getIsolationScope().setClient(undefined);
    Sentry.getGlobalScope().setClient(undefined);
  });

  it('registers the ServeTunnel integration for /monitoring and drops telemetry in staging', () => {
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport([]) });

    const options = Sentry.getClient()?.getOptions();
    const names = options?.integrations.map((integration) => integration.name) ?? [];
    expect(names).toContain('ServeTunnel');
    expect(
      options?.tracesSampler?.({
        name: 'GET /',
        attributes: { 'url.path': '/' },
        inheritOrSampleWith: (fallback) => fallback,
      }),
    ).toBe(0);
  });

  it('samples root HTTP spans up to 0.2 in production while skipping /monitoring and /api/health', () => {
    initServerMonitoring({ APP_ENV: 'production', SENTRY_DSN: DSN }, { transport: memoryTransport([]) });

    const options = Sentry.getClient()?.getOptions();
    expect(
      options?.tracesSampler?.({
        name: 'GET /pedido/1',
        attributes: { 'url.path': '/pedido/1' },
        inheritOrSampleWith: (fallback) => fallback,
      }),
    ).toBe(0.2);
    expect(
      options?.tracesSampler?.({
        name: 'POST /monitoring',
        attributes: { 'url.path': '/monitoring' },
        inheritOrSampleWith: (fallback) => fallback,
      }),
    ).toBe(0);
    expect(
      options?.tracesSampler?.({
        name: 'GET /api/health',
        attributes: { 'url.path': '/api/health' },
        inheritOrSampleWith: (fallback) => fallback,
      }),
    ).toBe(0);
  });

  it('drops non-root spans and scrubs query strings, headers and db statements in production', async () => {
    const sent: Sent = [];
    jest.spyOn(Math, 'random').mockReturnValue(0.05);
    initServerMonitoring({ APP_ENV: 'production', SENTRY_DSN: DSN }, { transport: memoryTransport(sent) });

    Sentry.startNewTrace(() => {
      Sentry.startSpan(
        {
          name: 'GET /pedido/42?token=secret&email=maria@example.com',
          op: 'http.server',
          attributes: {
            'url.path': '/pedido/42?token=secret',
            'http.request.headers.authorization': 'Bearer super-secret',
            'db.statement': 'SELECT * FROM users WHERE cpf = 12345678909',
          },
        },
        () => {
          Sentry.startSpan({ name: 'SELECT users', op: 'db.query', attributes: { 'db.statement': 'SELECT 1' } }, () => undefined);
        },
      );
    });
    await Sentry.flush(2000);
    await Sentry.close();

    expect(sent.length).toBeGreaterThan(0);
    const serialized = sent.map(serializeEnvelope).join('\n');
    expect(serialized).not.toContain('token=secret');
    expect(serialized).not.toContain('maria@example.com');
    expect(serialized).not.toContain('Bearer super-secret');
    expect(serialized).not.toContain('SELECT * FROM users');
    expect(serialized).not.toContain('SELECT users');
  });
});
