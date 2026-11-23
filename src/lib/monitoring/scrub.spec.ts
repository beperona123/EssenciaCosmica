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
      spans: [{ span_id: 'a', trace_id: 'b', start_timestamp: 1, status: 'ok', description: `GET https://x.example/a?cpf=${CPF_RAW}`, data: { 'http.query': `cpf=${CPF_RAW}`, 'url.full': `https://x.example/a?cpf=${CPF_RAW}` } }],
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

/**
 * Fixed ids with the digit runs that look like personal data to a pattern
 * (11 digits between letters, a trailing 10-digit run, a UUID whose last group
 * is 12 digits): the tracker refuses an event whose ids were rewritten.
 */
const EVENT_ID = 'a12345678901bcdefe0f1a1234567890';
const TRACE_ID = '1234567890abcdef1234567890abcdef';
const SPAN_ID = 'f12345678901abcd';
const PARENT_SPAN_ID = 'fa1234567890abcd';
const UUID = '123e4567-e89b-12d3-a456-426614174000';
const DEBUG_ID = 'a1b2c3d4-1234-5678-9abc-012345678901';
const CODE_ID = '0123456789abcdef0123456789abcdef01234567';

describe('scrubEvent — the tracker\'s own ids pass through untouched', () => {
  it('keeps event_id, trace ids, debug ids, user id and breadcrumb event_id byte for byte', () => {
    const out = scrubbed({
      event_id: EVENT_ID,
      contexts: { trace: { trace_id: TRACE_ID, span_id: SPAN_ID, parent_span_id: PARENT_SPAN_ID, op: 'http.server' } },
      debug_meta: { images: [{ type: 'wasm', debug_id: DEBUG_ID, code_id: CODE_ID, code_file: 'app:///_next/x.wasm' }] },
      user: { id: UUID },
      breadcrumbs: [{ message: 'x', event_id: EVENT_ID }],
    });

    expect(out.event_id).toBe(EVENT_ID);
    expect(out.contexts?.trace).toEqual({ trace_id: TRACE_ID, span_id: SPAN_ID, parent_span_id: PARENT_SPAN_ID, op: 'http.server' });
    expect(out.debug_meta?.images).toEqual([{ type: 'wasm', debug_id: DEBUG_ID, code_id: CODE_ID, code_file: 'app:///_next/x.wasm' }]);
    expect(out.user).toEqual({ id: UUID });
    expect(out.breadcrumbs?.[0]?.event_id).toBe(EVENT_ID);
  });

  it('keeps the event_id of a standalone breadcrumb', () => {
    expect(scrubBreadcrumb({ message: 'x', event_id: EVENT_ID })?.event_id).toBe(EVENT_ID);
  });

  it('does not whitelist the shape elsewhere: a 16-digit string in extra is still scrubbed', () => {
    const out = scrubbed({ extra: { account: '1234567890123456', trace_id: EVENT_ID, user: { id: UUID } } });

    expect(JSON.stringify(out.extra)).not.toContain('1234567890123456');
    expect(JSON.stringify(out.extra)).not.toContain(EVENT_ID);
    expect(JSON.stringify(out.extra)).not.toContain(UUID);
  });

  it('still scrubs an id position that holds something that is not an id', () => {
    const out = scrubbed({
      event_id: EMAIL,
      contexts: { trace: { trace_id: CPF_RAW, span_id: '12345678909', parent_span_id: PHONE } },
      user: { id: CPF_RAW },
    });

    expect(leaks(out)).toEqual([]);
  });
});

describe('scrubEvent — client IPv6 in free text', () => {
  it.each([
    'peer 2804:14c:65:8000::1 closed',
    'peer 2001:0db8:85a3:0000:0000:8a2e:0370:7334 closed',
    'peer fe80::1ff:fe23:4567:890a closed',
    'peer ::ffff:203.0.113.77 closed',
    'peer 64:ff9b::203.0.113.77 closed',
    'peer [2804:14c:65:8000::1]:443 closed',
  ])('redacts the address in %p', (message) => {
    const text = scrubbed({ message }).message ?? '';

    expect(text).toContain('[REDACTED]');
    expect(text).not.toMatch(/2804|0db8|fe80|ffff|ff9b|203\.0\.113/);
  });

  it.each([
    'failed at 12:34:56 UTC',
    'at Object.<anonymous> (node:internal/modules/cjs/loader:12:3)',
    'at run (file:///app/.next/server/chunks/x.js:12:34)',
    'started 2026-11-23T16:48:54.123Z after 3:45',
    'std::string overflow in Foo::bar',
  ])('leaves %p alone', (message) => {
    expect(scrubbed({ message }).message).toBe(message);
  });
});

describe('scrubEvent — numbers', () => {
  it('redacts 10 to 14 digit integers under a neutral key, in extra, tags, contexts and breadcrumb data', () => {
    const out = scrubbed({
      extra: { n: 12345678909, cnpj: 12345678000195, phone: 11912345678, nested: [{ v: 11912345678 }] },
      tags: { t: 12345678909 },
      contexts: { custom: { n: 12345678909 } },
      breadcrumbs: [{ data: { n: 12345678909 } }],
    });

    expect(JSON.stringify(out)).not.toMatch(/12345678909|12345678000195|11912345678/);
  });

  it('keeps timestamps, line and column numbers and small numbers', () => {
    const out = scrubbed({
      timestamp: 1763916534,
      breadcrumbs: [{ timestamp: 1763916534, message: 'x' }],
      extra: { count: 42, price: 123456789 },
      exception: { values: [{ type: 'Error', stacktrace: { frames: [{ filename: 'a.js', lineno: 12, colno: 3 }] } }] },
    });

    expect(out.timestamp).toBe(1763916534);
    expect(out.breadcrumbs?.[0]?.timestamp).toBe(1763916534);
    expect(out.extra).toEqual({ count: 42, price: 123456789 });
    expect(out.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({ filename: 'a.js', lineno: 12, colno: 3 });
  });
});

describe('scrubEvent — object and Map keys', () => {
  it('scrubs personal data used as a key', () => {
    const out = scrubbed({
      extra: { [EMAIL]: 1, [CPF]: 2, byPhone: new Map([[PHONE, 3]]) },
    });

    expect(leaks(out)).toEqual([]);
  });

  it('keeps both values when two keys scrub to the same text', () => {
    const out = scrubbed({ extra: { 'a@example.com': 1, 'b@example.com': 2 } });

    expect(Object.values(out.extra ?? {}).sort()).toEqual([1, 2]);
  });
});

describe('scrubEvent — database rows', () => {
  it.each(['detail', 'parameters', 'params', 'bindings'])('redacts the value of %s', (key) => {
    const out = scrubbed({ extra: { [key]: ['Maria da Silva', 'Rua das Flores 10'] } });

    expect(leaks(out)).toEqual([]);
  });

  it.each([
    `new row violates check constraint "x"; Failing row contains (1, ${NAME}, ${STREET} 10)`,
    `duplicate key value violates unique constraint; Key (name)=(${NAME}) already exists.`,
  ])('redacts the row text inside %p', (message) => {
    const out = scrubbed({ message, exception: { values: [{ type: 'Error', value: message }] } });

    expect(leaks(out)).toEqual([]);
  });
});

/**
 * The regexes are quadratic on long runs and `beforeSend` runs on the event
 * loop, so every string is cut before any pattern touches it and one event has
 * a total character budget. Asserted on the output, not on wall-clock time.
 */
describe('scrubEvent — bounded work on hostile text', () => {
  const CUT = 4096;
  const MARKER = '[Truncated]';

  it.each(['/', 'a', '1', '1-'])('cuts a 64k run of %p in message, exception value, extra and a key', (unit) => {
    const run = unit.repeat(Math.ceil(64_000 / unit.length));

    const out = scrubbed({
      message: run,
      exception: { values: [{ type: 'Error', value: run }] },
      extra: { text: run, [run]: 1 },
    });

    const key = Object.keys(out.extra ?? {}).find((k) => k !== 'text') ?? '';
    for (const text of [out.message, out.exception?.values?.[0]?.value, out.extra?.text, key]) {
      expect(typeof text).toBe('string');
      expect((text as string).length).toBeLessThanOrEqual(CUT + MARKER.length);
      expect((text as string).endsWith(MARKER)).toBe(true);
    }
  });

  it('does not leave a fragment of a CPF that straddles the cut', () => {
    for (const cpf of [CPF, CPF_RAW]) {
      const out = scrubbed({ message: `${'a '.repeat(2045)}${cpf} tail` });

      expect(out.message).toMatch(/\[Truncated\]$/);
      expect(out.message).not.toMatch(/\d/);
    }
  });

  it('does not leave a fragment of an e-mail that straddles the cut', () => {
    const out = scrubbed({ message: `${'a '.repeat(2044)}${EMAIL} tail` });

    expect(out.message).toMatch(/\[Truncated\]$/);
    expect(out.message).not.toMatch(/maria|silva|@|example/);
  });

  it('keeps text under the cut whole', () => {
    expect(scrubbed({ message: 'short message' }).message).toBe('short message');
  });

  it('stops spending work on one event after its character budget', () => {
    const chunk = 'ab '.repeat(1300);
    const extra = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`k${i}`, chunk]));

    const out = scrubbed({ extra });

    const values = Object.values(out.extra ?? {});
    expect(values.filter((v) => v === MARKER).length).toBeGreaterThan(0);
    expect(JSON.stringify(out).length).toBeLessThan(260_000);
  });

  it('still passes an id through after the budget is spent', () => {
    const chunk = 'ab '.repeat(1300);
    const extra = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`k${i}`, chunk]));

    expect(scrubbed({ extra, event_id: EVENT_ID, user: { id: UUID } })).toMatchObject({ event_id: EVENT_ID, user: { id: UUID } });
  });
});

describe('scrubEvent — cookie and session pairs in free text', () => {
  it.each([
    ['sessionid', 'cookie sessionid=Zm9vYmFyc2VjcmV0Y29va2ll rejeitado'],
    ['JSESSIONID', 'Set-Cookie: JSESSIONID=A1B2C3D4E5F6G7H8; Path=/'],
    ['connect.sid', 'connect.sid=s%3Aabc123.def456 expirou'],
    ['csrf token pair', 'csrftoken=Zm9vYmFyc2VjcmV0 invalido'],
  ])('removes the value of a %s pair from exception value and message', (_label, text) => {
    const out = scrubbed({ message: text, exception: { values: [{ type: 'Error', value: text }] } });

    const secret = /(?:=|%3A)([\w.%]{8,})/.exec(text)?.[1] ?? '';
    expect(secret).not.toBe('');
    expect(JSON.stringify(out)).not.toContain(secret);
  });

  it('leaves unrelated key=value text alone', () => {
    const out = scrubbed({ message: 'retry=3 inside=ok author=ana' });

    expect(out.message).toBe('retry=3 inside=ok author=ana');
  });
});
