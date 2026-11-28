import type { StreamedSpanJSON } from '@sentry/core';
import type { Client, Span } from '@sentry/core';
import { buildTracingOptions, MAX_PROD_TRACE_SAMPLE_RATE, scrubSpanLifecycle } from './tracing';

describe('buildTracingOptions (error-monitoring performance sampling)', () => {
  it('disables tracing (0) outside production even when parent is sampled or route is storefront', () => {
    for (const tier of [undefined, 'dev', 'test', 'staging'] as const) {
      const { tracesSampler } = buildTracingOptions(tier);
      expect(
        tracesSampler({
          name: 'GET /produtos',
          attributes: {},
          inheritOrSampleWith: () => 1,
          parentSampled: true,
        }),
      ).toBe(0);
    }
  });

  it('samples at most 0.2 in production and drops tunnel/health routes to 0', () => {
    const { tracesSampler } = buildTracingOptions('production');
    const rate = tracesSampler({
      name: 'GET /produtos',
      attributes: { 'url.path': '/produtos' },
      inheritOrSampleWith: (fallback) => fallback,
    });
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThanOrEqual(MAX_PROD_TRACE_SAMPLE_RATE);
    expect(MAX_PROD_TRACE_SAMPLE_RATE).toBeLessThanOrEqual(0.2);

    expect(
      tracesSampler({
        name: 'POST /monitoring',
        attributes: { 'url.path': '/monitoring' },
        inheritOrSampleWith: (fallback) => fallback,
      }),
    ).toBe(0);
    expect(
      tracesSampler({
        name: 'GET /api/health/ready',
        attributes: { 'url.path': '/api/health/ready' },
        inheritOrSampleWith: (fallback) => fallback,
      }),
    ).toBe(0);
  });

  it('ignores non-root and low-level database/client/cache spans via ignoreSpans', () => {
    const { ignoreSpans } = buildTracingOptions('production');
    expect(Array.isArray(ignoreSpans)).toBe(true);
    expect(ignoreSpans.length).toBeGreaterThan(0);

    const opFilters = ignoreSpans
      .map((entry) => (typeof entry === 'object' && entry !== null && 'op' in entry ? entry.op : undefined))
      .filter((op): op is RegExp => op instanceof RegExp);
    expect(opFilters.some((re) => re.test('db.query') && re.test('http.client') && re.test('cache.get'))).toBe(true);
    expect(opFilters.some((re) => re.test('http.server'))).toBe(false);
  });

  it('beforeSendSpan strips URL query, headers, db statement, and non-allow-listed attributes', () => {
    const { beforeSendSpan } = buildTracingOptions('production');
    const span: StreamedSpanJSON = {
      trace_id: '0123456789abcdef0123456789abcdef',
      span_id: '0123456789abcdef',
      name: 'GET /pedido?email=maria@example.com&cpf=12345678909',
      start_timestamp: 1000,
      end_timestamp: 1001,
      status: 'ok',
      is_segment: true,
      attributes: {
        'sentry.op': 'http.server',
        'sentry.origin': 'auto.http.node',
        'sentry.sample_rate': 0.2,
        'http.request.method': 'GET',
        'http.response.status_code': 200,
        'http.route': '/pedido/[id]',
        'url.path': '/pedido/123?email=maria@example.com&token=secret',
        'url.query': 'email=maria@example.com',
        'url.full': 'https://loja.test/pedido/123?cpf=12345678909',
        'http.request.header.cookie': 'sessionid=secret',
        'http.request.header.authorization': 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzIjoxfQ.sig',
        'http.request.header.x-forwarded-for': '203.0.113.42',
        'db.statement': "SELECT * FROM \"User\" WHERE email = 'maria@example.com'",
        'db.query.text': 'SELECT * FROM "Order"',
        'client.address': '203.0.113.42',
        'user.email': 'maria@example.com',
      },
    };

    const out = beforeSendSpan(span);
    const serialized = JSON.stringify(out);

    expect(serialized).not.toContain('maria@example.com');
    expect(serialized).not.toContain('12345678909');
    expect(serialized).not.toContain('sessionid=secret');
    expect(serialized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(serialized).not.toContain('203.0.113.42');
    expect(serialized).not.toContain('SELECT *');
    expect(serialized).not.toContain('token=secret');
    expect(serialized).not.toContain('url.query');
    expect(serialized).not.toContain('db.statement');
    expect(serialized).not.toContain('http.request.header');

    expect(out.name).toBe('GET /pedido');
    expect(out.attributes).toEqual({
      'sentry.op': 'http.server',
      'sentry.origin': 'auto.http.node',
      'sentry.sample_rate': 0.2,
      'http.request.method': 'GET',
      'http.response.status_code': 200,
      'http.route': '/pedido/[id]',
      'url.path': '/pedido/123',
    });
  });
});

describe('scrubSpanLifecycle', () => {
  it('strips the query string from live span names with the loaded SDK span reader', () => {
    const handlers: Record<string, (span: Span) => void> = {};
    const client = { on: (hook: string, cb: (span: Span) => void) => { handlers[hook] = cb; } } as unknown as Client;
    const span = { name: 'GET /checkout?cpf=123', updateName: jest.fn() };
    scrubSpanLifecycle(client, (s) => ({ name: (s as unknown as typeof span).name }));
    handlers.spanStart(span as unknown as Span);
    expect(span.updateName).toHaveBeenCalledWith('GET /checkout');
  });
});
