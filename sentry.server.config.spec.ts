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
import { initServerMonitoring } from './sentry.server.config';

const DSN = 'https://k@example.test/1';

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

  it('keeps tracing off and turns off the integrations that collect on their own', () => {
    initServerMonitoring({ APP_ENV: 'staging', SENTRY_DSN: DSN }, { transport: memoryTransport([]) });

    const options = Sentry.getClient()?.getOptions();
    const names = options?.integrations.map((integration) => integration.name) ?? [];
    expect(options?.tracesSampleRate).toBeUndefined();
    expect(options?.tracesSampler).toBeUndefined();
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
