/**
 * `error-monitoring` "No personal data reaches the error tracker": the scrubber
 * is the last stop before an event leaves the app, so every test asserts on the
 * serialized result (`leaks`) rather than on one field, and the scrubber fails
 * closed (a throw drops the event).
 */
import type { Breadcrumb, Event } from '@sentry/nextjs';
import { scrubBreadcrumb, scrubEvent } from './scrub';

const CPF = '123.456.789-09';
const CPF_RAW = '12345678909';
const EMAIL = 'maria.silva@example.com';
const PHONE = '(11) 91234-5678';
const PHONE_RAW = '11912345678';
const NAME = 'Maria da Silva';
const STREET = 'Rua das Flores';
const CITY = 'Campinas';
const CEP = '13010-000';
const IP = '203.0.113.77';
const COOKIE = 'accessToken=eyJhbGciOi.payload.sig; refreshToken=r-123';
const BEARER = 'Bearer top-secret-token';
const BODY = '{"cpf":"12345678909","email":"maria.silva@example.com"}';

const PII = [CPF, CPF_RAW, EMAIL, PHONE, PHONE_RAW, NAME, STREET, CITY, CEP, IP, COOKIE, BEARER, 'top-secret-token', 'r-123'];

function leaks(value: unknown, needles: readonly string[] = PII): string[] {
  const text = JSON.stringify(value);
  return needles.filter((needle) => text.includes(needle));
}

function scrubbed(event: Event): Event {
  const out = scrubEvent(event);
  if (out === null) throw new Error('event was dropped');
  return out;
}

describe('scrubEvent — request, user and client IP', () => {
  const event: Event = {
    message: 'checkout failed',
    request: {
      url: `https://loja.example/api/checkout?email=${EMAIL}&cpf=${CPF_RAW}&token=abc#frag=${CPF}`,
      method: 'POST',
      query_string: `email=${EMAIL}&cpf=${CPF_RAW}`,
      cookies: { accessToken: 'tok', refreshToken: 'r-123' },
      data: BODY,
      env: { REMOTE_ADDR: IP },
      headers: {
        Authorization: BEARER,
        Cookie: COOKIE,
        'Set-Cookie': COOKIE,
        'Proxy-Authorization': BEARER,
        'X-Forwarded-For': IP,
        'cf-connecting-ip': IP,
        'x-real-ip': IP,
        'true-client-ip': IP,
        'x-api-key': 'k-1',
        'x-origin-verify': 'o-1',
        Referer: `https://loja.example/conta?email=${EMAIL}`,
        'User-Agent': 'Mozilla/5.0',
        'Content-Type': 'application/json',
      },
    },
    user: { id: 'user-1', email: EMAIL, username: NAME, name: NAME, ip_address: IP, segment: 'x' },
  };

  it('drops body, cookies, query string, env and every header outside the allow-list', () => {
    const out = scrubbed(event);

    expect(leaks(out)).toEqual([]);
    expect(out.request).toEqual({
      url: 'https://loja.example/api/checkout',
      method: 'POST',
      headers: { 'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/json' },
    });
  });

  it('keeps only the internal id of the user, never e-mail, name or IP', () => {
    expect(scrubbed(event).user).toEqual({ id: 'user-1' });
  });

  it('removes the client IP wherever it appears as a key, at any depth', () => {
    const out = scrubbed({
      extra: { ip_address: IP, nested: [{ 'x-forwarded-for': IP, clientIp: IP, ip: IP }] },
      contexts: { custom: { 'cf-connecting-ip': IP } },
    });
    expect(leaks(out, [IP])).toEqual([]);
  });
});

describe('scrubEvent — personal data by key, in nested objects and arrays', () => {
  it('redacts CPF, e-mail, phone, name and address fields in extra, tags and contexts', () => {
    const out = scrubbed({
      extra: {
        order: {
          cpf: CPF_RAW,
          buyer: { email: EMAIL, phone: PHONE, name: NAME, firstName: 'Maria', lastName: 'Silva', fullName: NAME },
          shipping: [{ address: { street: STREET, number: '10', complement: 'ap 2', cep: CEP, city: CITY } }],
          items: [{ sku: 'oleo-1', qty: 2 }],
        },
        accessToken: 'tok',
        'x-auth-token': 'tok2',
        sessionId: 'sess',
        password: 'p',
      },
      tags: { email: EMAIL, route: '/api/checkout' },
      contexts: { checkout: { recipientName: NAME, bairro: 'Centro', logradouro: STREET } },
    });

    expect(leaks(out)).toEqual([]);
    expect(out.extra?.order).toMatchObject({ items: [{ sku: 'oleo-1', qty: 2 }] });
    expect(out.tags).toMatchObject({ route: '/api/checkout' });
  });
});

describe('scrubEvent — personal data in free text', () => {
  it.each([
    ['CPF with punctuation', `Pedido recusado para ${CPF}`],
    ['CPF without punctuation', `Pedido recusado para ${CPF_RAW}`],
    ['CPF glued to a label', `cpf${CPF_RAW} invalido`],
    ['e-mail', `Falha ao enviar para ${EMAIL}`],
    ['phone with mask', `SMS para ${PHONE}`],
    ['phone with country code', 'SMS para +55 11 91234-5678'],
    ['phone digits only', `SMS para ${PHONE_RAW}`],
    ['client IPv4', `rate limited ${IP}`],
  ])('removes %s from exception value, message and logentry', (_label, text) => {
    const out = scrubbed({
      message: text,
      logentry: { message: text, params: [text] },
      exception: { values: [{ type: 'Error', value: text }] },
    });

    expect(leaks(out, [CPF, CPF_RAW, EMAIL, PHONE, PHONE_RAW, '91234-5678', IP])).toEqual([]);
    expect(out.exception?.values?.[0]?.type).toBe('Error');
  });

  it('removes the query string from URLs embedded in free text', () => {
    const out = scrubbed({
      exception: { values: [{ type: 'Error', value: `GET https://api.example/v1/x?email=${EMAIL}&k=1 failed (/rota?token=abc)` }] },
    });
    expect(JSON.stringify(out)).not.toMatch(/\?email|token=abc|example\.com/);
    expect(out.exception?.values?.[0]?.value).toContain('https://api.example/v1/x');
  });
});

describe('scrubEvent — causes and linked exceptions', () => {
  it('scrubs every linked exception, stack frame variables and source context', () => {
    const out = scrubbed({
      exception: {
        values: [
          { type: 'Error', value: `inner ${CPF}`, mechanism: { type: 'chained', data: { email: EMAIL } } },
          {
            type: 'ExternalServiceError',
            value: `outer ${EMAIL}`,
            stacktrace: {
              frames: [{ filename: 'app.js', function: 'pay', lineno: 10, vars: { cpf: CPF, anything: PHONE }, context_line: `const e = '${EMAIL}'` }],
            },
          },
        ],
      },
    });

    expect(leaks(out)).toEqual([]);
    expect(out.exception?.values?.[1]?.stacktrace?.frames?.[0]).toMatchObject({ filename: 'app.js', function: 'pay', lineno: 10 });
    expect(out.exception?.values?.[1]?.stacktrace?.frames?.[0]).not.toHaveProperty('vars');
  });

  it('flattens Error instances held in extra, with their own fields and cause chain', () => {
    const cause = new Error(`db down for ${CPF}`);
    const error = Object.assign(new Error(`wrapped ${EMAIL}`, { cause }), {
      details: { email: EMAIL, attempt: 2 },
      provider: { body: `{"cpf":"${CPF_RAW}"}` },
    });

    const out = scrubbed({ extra: { error } });

    expect(leaks(out)).toEqual([]);
    expect(JSON.stringify(out)).toContain('wrapped');
    expect(JSON.stringify(out)).toContain('db down for');
    expect(JSON.stringify(out)).toContain('"attempt":2');
  });
});

describe('scrubEvent — breadcrumbs, spans and URLs', () => {
  it('scrubs breadcrumb message and data, including URLs with a query string', () => {
    const out = scrubbed({
      breadcrumbs: [
        { category: 'console', message: `user ${EMAIL} paid with ${CPF}`, timestamp: 1700000000.5 },
        { category: 'fetch', data: { url: `https://api.example/pay?cpf=${CPF_RAW}`, method: 'POST', body: BODY, headers: { cookie: COOKIE } } },
        { category: 'navigation', data: { from: `/conta?email=${EMAIL}`, to: '/pedidos' } },
      ],
    });

    expect(leaks(out)).toEqual([]);
    expect(out.breadcrumbs?.[0]?.timestamp).toBe(1700000000.5);
    expect(out.breadcrumbs?.[1]?.data).toMatchObject({ url: 'https://api.example/pay', method: 'POST' });
    expect(out.breadcrumbs?.[2]?.data).toMatchObject({ from: '/conta', to: '/pedidos' });
  });

  it('scrubs span and transaction URLs', () => {
    const out = scrubbed({
      type: 'transaction',
      transaction: `GET /conta?email=${EMAIL}`,
      spans: [{ span_id: 'a', trace_id: 'b', start_timestamp: 1, description: `GET https://x.example/a?cpf=${CPF_RAW}`, data: { 'http.query': `cpf=${CPF_RAW}`, 'url.full': `https://x.example/a?cpf=${CPF_RAW}` } }],
    });
    expect(leaks(out)).toEqual([]);
  });

  it('scrubBreadcrumb applies the same rules to one breadcrumb', () => {
    const crumb: Breadcrumb = { message: `to ${EMAIL}`, data: { url: `/x?cpf=${CPF_RAW}`, nested: { cpf: CPF } } };
    expect(leaks(scrubBreadcrumb(crumb))).toEqual([]);
  });
});

describe('scrubEvent — robustness', () => {
  it('terminates on circular references', () => {
    const loop: Record<string, unknown> = { label: 'loop', email: EMAIL };
    loop.self = loop;
    loop.list = [loop, { again: loop }];

    const out = scrubbed({ extra: { loop } });

    expect(leaks(out)).toEqual([]);
    expect(JSON.stringify(out)).toContain('[CIRCULAR]');
  });

  it('treats Map keys like object keys and unwraps Sets', () => {
    const out = scrubbed({ extra: { byField: new Map([['cpf', CPF_RAW], ['sku', 'oleo-1']]), emails: new Set([EMAIL]) } });

    expect(leaks(out)).toEqual([]);
    expect(out.extra?.byField).toEqual({ cpf: '[REDACTED]', sku: 'oleo-1' });
  });

  it('truncates absurdly deep structures instead of overflowing the stack', () => {
    let deep: Record<string, unknown> = { leaf: CPF };
    for (let i = 0; i < 5000; i += 1) deep = { child: deep };

    const out = scrubEvent({ extra: { deep } });

    expect(out).not.toBeNull();
    expect(leaks(out)).toEqual([]);
    expect(JSON.stringify(out)).toContain('[Truncated]');
  });

  it('never mutates the caller\'s live objects', () => {
    const live: Event = {
      message: `to ${EMAIL}`,
      request: { url: `https://x.example/a?cpf=${CPF_RAW}`, data: BODY, headers: { cookie: COOKIE } },
      user: { id: '1', email: EMAIL, ip_address: IP },
      extra: { cpf: CPF, list: [{ email: EMAIL }], error: new Error(`boom ${CPF}`) },
      breadcrumbs: [{ message: EMAIL, data: { url: `/a?e=${EMAIL}` } }],
    };
    const before = JSON.stringify(live);
    const errorMessage = (live.extra?.error as Error).message;

    scrubEvent(live);

    expect(JSON.stringify(live)).toBe(before);
    expect((live.extra?.error as Error).message).toBe(errorMessage);
  });

  it('keeps SDK and runtime metadata that only look like personal fields', () => {
    const out = scrubbed({
      event_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      timestamp: 1700000000.123,
      level: 'error',
      platform: 'node',
      release: 'abc123def',
      environment: 'production',
      sdk: { name: 'sentry.javascript.nextjs', version: '11.16.0' },
      contexts: { runtime: { name: 'node', version: 'v22.0.0' }, os: { name: 'Linux' } },
    });

    expect(out).toMatchObject({
      event_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      timestamp: 1700000000.123,
      sdk: { name: 'sentry.javascript.nextjs' },
      contexts: { runtime: { name: 'node' }, os: { name: 'Linux' } },
    });
  });

  it('fails closed: when scrubbing throws, the event is dropped, not sent raw', () => {
    const hostile = {
      get boom(): string {
        throw new Error(`cannot read ${EMAIL}`);
      },
    };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(scrubEvent({ extra: hostile })).toBeNull();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(EMAIL);
    expect(scrubBreadcrumb({ data: hostile })).toBeNull();

    warn.mockRestore();
  });
});
