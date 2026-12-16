import type {
  Client,
  ClientOptions,
  Span,
  StreamedSpanJSON,
  TracesSamplerSamplingContext,
} from '@sentry/core';
import type { AppTier } from '../tiers';
import { redact } from '../redact';

export const MAX_PROD_TRACE_SAMPLE_RATE = 0.2;

const SAMPLED_PROD_RATE = 0.2;

const SILENT_TRACE_PREFIXES = ['/monitoring', '/api/health'] as const;

const ALLOWED_SPAN_ATTRIBUTES = new Set([
  'sentry.op',
  'sentry.origin',
  'sentry.source',
  'sentry.sample_rate',
  'http.request.method',
  'http.response.status_code',
  'http.route',
  'url.path',
]);

const NON_ROOT_IGNORED_SPANS: NonNullable<ClientOptions['ignoreSpans']> = [
  { op: /^(?:db|cache|redis|http\.client|middleware|resource|browser\.paint)/i },
  { attributes: { 'url.path': /^\/monitoring\/?$/ } },
  { attributes: { 'url.path': /^\/api\/health(?:\/.*)?$/ } },
];

function stripQueryAndHash(value: string): string {
  return value.replace(/[?#][^\s"'<>)]*/g, '');
}

function readSpanPath(context: TracesSamplerSamplingContext): string {
  const raw = context.attributes?.['url.path'];
  if (typeof raw === 'string') return raw;
  const match = /\s(\/[^\s?#]*)/.exec(context.name ?? '');
  return match?.[1] ?? context.name ?? '';
}

export type TracingOptions = {
  tracesSampler: (context: TracesSamplerSamplingContext) => number;
  ignoreSpans: NonNullable<ClientOptions['ignoreSpans']>;
  beforeSendSpan: (span: StreamedSpanJSON) => StreamedSpanJSON;
};

// Apenas production amostra requisições (<= 20%); outros tiers retornam 0 mesmo com headers de trace
export function buildTracingOptions(tier: AppTier | undefined): TracingOptions {
  return {
    tracesSampler: (context) => {
      if (tier !== 'production') return 0;
      const path = readSpanPath(context);
      if (SILENT_TRACE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
        return 0;
      }
      return SAMPLED_PROD_RATE;
    },
    ignoreSpans: NON_ROOT_IGNORED_SPANS,
    beforeSendSpan: (span) => {
      const attributes: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(span.attributes ?? {})) {
        if (!ALLOWED_SPAN_ATTRIBUTES.has(key)) continue;
        attributes[key] = typeof value === 'string' ? redact(stripQueryAndHash(value)) : value;
      }
      return {
        ...span,
        name: redact(stripQueryAndHash(span.name)),
        attributes: attributes as StreamedSpanJSON['attributes'],
      };
    },
  };
}

/**
 * Sanitiza nomes de spans em `spanStart`/`spanEnd` e `createDsc` para evitar query string ou PII no header `trace.transaction` antes de `beforeSendSpan`.
 * Recebe `readSpan` por parâmetro para manter este módulo sem imports de valor de `@sentry/*` fora do bundle inicial do navegador.
 */
export function scrubSpanLifecycle(
  client: Client | undefined,
  readSpan: (span: Span) => { name?: string },
): void {
  if (!client || typeof client.on !== 'function') return;
  const scrub = (span: Span) => {
    const raw = readSpan(span).name;
    if (!raw) return;
    const clean = redact(stripQueryAndHash(raw));
    if (clean !== raw) span.updateName(clean);
  };
  client.on('spanStart', scrub);
  client.on('spanEnd', scrub);
  client.on('createDsc', (dsc) => {
    if (typeof dsc.transaction === 'string') {
      dsc.transaction = redact(stripQueryAndHash(dsc.transaction));
    }
  });
}
