import type {
  Client,
  ClientOptions,
  Span,
  StreamedSpanJSON,
  TracesSamplerSamplingContext,
} from '@sentry/core';
import type { AppTier } from '../tiers';
import { redact } from '../redact';

/** Production cap from `error-monitoring` ("Request performance is sampled": <= 20%). */
export const MAX_PROD_TRACE_SAMPLE_RATE = 0.2;

const SAMPLED_PROD_RATE = 0.2;

const SILENT_TRACE_PREFIXES = ['/monitoring', '/api/health'] as const;

/** Structural attributes safe to send with sampled spans (no headers, query strings, user fields, or SQL). */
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

/**
 * Builds sampling, span-ignore, and span-scrubbing options for the server and browser SDKs.
 * Only `production` samples requests (at most 20%); all other tiers return 0 regardless of incoming trace headers.
 */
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
 * Scrubs live span names on `spanStart` and `spanEnd` so the Dynamic Sampling Context (`trace.transaction`
 * envelope header) cannot leak URL query strings or PII before `beforeSendSpan` runs.
 * `readSpan` is the loaded SDK's `spanToJSON`: taking it as an argument keeps this module free of
 * value imports from `@sentry/*`, so the SDK stays out of the root browser bundle.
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
