import type { Breadcrumb, Event } from '@sentry/nextjs';
import { logWarn } from '../log';
import { isSensitiveKey, redact } from '../redact';

/**
 * The last stop before an event leaves the app (`error-monitoring` "No personal
 * data reaches the error tracker"). It builds a new, scrubbed copy — the
 * caller's live objects are never touched — and fails closed: if anything
 * throws, the event is dropped rather than sent raw.
 *
 * Personal data is removed three ways: by key (the vocabulary of `redact`, plus
 * the monitoring-only keys below), by pattern inside every string (CPF, CNPJ,
 * e-mail, phone, JWT, secret query params from `redact`, plus loose CPFs,
 * client IPv4 and URL query strings here), and by shape (request body,
 * cookies, query string and non-allow-listed headers, `user` other than its id,
 * stack frame variables).
 */

const REDACTED = '[REDACTED]';
const MAX_DEPTH = 24;
const MAX_NODES = 20_000;

/** Keys `redact` does not know: client addresses, request carriers, name parts, address parts. */
const MONITORING_PII_KEY =
  /^(ip|ip_?address|client_?ip|remote_?addr(?:ess)?|x-forwarded-for|x-real-ip|cf-connecting-ip|true-client-ip|forwarded|cookies|set-cookie|query_?string|query|body|raw_?body|request_?body|response_?body|first_?name|last_?name|full_?name|user_?name|sobrenome|city|cidade|zip|zip_?code|postal_?code)$/i;

/** Secret-bearing names, matched anywhere in the key (`x-auth-token`, `sessionId`, `csrf_token`). */
const SECRET_LIKE_KEY = /(token|secret|passw(?:or)?d|senha|cookie|authorization|api[-_]?key|credential|session|bearer|jwt|csrf)/i;

/** Request headers that may leave; everything else (authorization, cookies, client IP, custom secrets) is dropped. */
const ALLOWED_REQUEST_HEADERS = new Set([
  'user-agent',
  'content-type',
  'content-length',
  'accept',
  'accept-language',
  'host',
]);

/** SDK metadata whose `name`/`version` keys are not personal data. */
const STRUCTURAL_CONTEXTS = new Set(['runtime', 'os', 'browser']);

const ABSOLUTE_URL_QUERY = /(https?:\/\/[^\s?#"'<>()]+)[?#][^\s"'<>)]*/gi;
const RELATIVE_URL_QUERY = /(\/[\w\-./%~]*)\?[^\s"'#<>)]*/g;
const LOOSE_CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g;
const IPV4 = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;

function scrubString(input: string): string {
  const withoutQuery = input.replace(ABSOLUTE_URL_QUERY, '$1').replace(RELATIVE_URL_QUERY, '$1');
  return redact(withoutQuery).replace(LOOSE_CPF, REDACTED).replace(IPV4, REDACTED);
}

function isPiiKey(key: string, value: unknown): boolean {
  return isSensitiveKey(key, value) || MONITORING_PII_KEY.test(key) || SECRET_LIKE_KEY.test(key);
}

type Walk = { ancestors: WeakSet<object>; nodes: number };

function isError(value: object): value is Error {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';
}

function errorFields(error: Error): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...error, name: error.name, message: error.message };
  if (typeof error.stack === 'string') fields.stack = error.stack;
  if (error.cause !== undefined) fields.cause = error.cause;
  return fields;
}

function scrubObject(source: object, walk: Walk, depth: number, byKey: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    // `vars` are a stack frame's local variables: arbitrary application data.
    if (key === '__proto__' || key === 'vars') continue;
    out[key] = byKey && isPiiKey(key, value) ? REDACTED : scrubValue(value, walk, depth + 1, byKey);
  }
  return out;
}

function scrubValue(value: unknown, walk: Walk, depth: number, byKey: boolean): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return '[BigInt]';
  if (typeof value === 'symbol') return '[Symbol]';
  if (typeof value === 'function') return '[Function]';

  if (depth >= MAX_DEPTH || walk.nodes >= MAX_NODES) return '[Truncated]';
  if (walk.ancestors.has(value)) return '[CIRCULAR]';
  walk.nodes += 1;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return '[Binary]';

  walk.ancestors.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => scrubValue(item, walk, depth + 1, byKey));
    if (value instanceof Set) return scrubValue(Array.from(value), walk, depth + 1, byKey);
    if (value instanceof Map) {
      const entries = Array.from(value, ([key, item]): [string, unknown] => [String(key), item]);
      return scrubObject(Object.fromEntries(entries), walk, depth, byKey);
    }
    return scrubObject(isError(value) ? errorFields(value) : value, walk, depth, byKey);
  } finally {
    walk.ancestors.delete(value);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scrubRequest(request: unknown): Record<string, unknown> | undefined {
  if (!isRecord(request)) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof request.url === 'string') out.url = scrubString(request.url.split(/[?#]/, 1)[0] ?? '');
  if (typeof request.method === 'string') out.method = request.method;
  if (isRecord(request.headers)) {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (ALLOWED_REQUEST_HEADERS.has(name.toLowerCase()) && typeof value === 'string') {
        headers[name] = scrubString(value);
      }
    }
    out.headers = headers;
  }
  return out;
}

/** Only the internal id of the user survives: never e-mail, name, username or IP. */
function scrubUser(user: unknown): Record<string, unknown> | undefined {
  if (!isRecord(user)) return undefined;
  const { id } = user;
  if (typeof id === 'string') return { id: scrubString(id) };
  if (typeof id === 'number') return { id };
  return {};
}

function scrubContexts(contexts: unknown, walk: Walk): unknown {
  if (!isRecord(contexts)) return scrubValue(contexts, walk, 1, true);
  const out: Record<string, unknown> = {};
  for (const [name, context] of Object.entries(contexts)) {
    out[name] = scrubValue(context, walk, 2, !STRUCTURAL_CONTEXTS.has(name));
  }
  return out;
}

function scrubEventUnsafe(event: Event): Record<string, unknown> {
  const walk: Walk = { ancestors: new WeakSet(), nodes: 0 };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    switch (key) {
      case 'request': {
        const request = scrubRequest(value);
        if (request !== undefined) out.request = request;
        break;
      }
      case 'user': {
        const user = scrubUser(value);
        if (user !== undefined) out.user = user;
        break;
      }
      case 'sdk':
        out.sdk = scrubValue(value, walk, 1, false);
        break;
      case 'contexts':
        out.contexts = scrubContexts(value, walk);
        break;
      // SDK-internal; carries the raw request and live scopes, and is removed before the envelope is built.
      case 'sdkProcessingMetadata':
        break;
      default:
        out[key] = scrubValue(value, walk, 1, true);
    }
  }
  return out;
}

function dropped(what: string): null {
  logWarn('monitoring', `${what} dropped: scrubber failed`);
  return null;
}

/**
 * Scrubbed copy of `event`, or `null` (drop it) when scrubbing fails. Shaped
 * for `beforeSend`.
 */
export function scrubEvent<T extends Event>(event: T): T | null {
  try {
    return scrubEventUnsafe(event) as T;
  } catch {
    return dropped('event');
  }
}

/** Scrubbed copy of `breadcrumb`, or `null` (drop it) when scrubbing fails. Shaped for `beforeBreadcrumb`. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  try {
    const scrubbed = scrubValue(breadcrumb, { ancestors: new WeakSet(), nodes: 0 }, 0, true);
    return isRecord(scrubbed) ? scrubbed : null;
  } catch {
    return dropped('breadcrumb');
  }
}
