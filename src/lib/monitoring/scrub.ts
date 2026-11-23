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

/** Keys `redact` does not know: client addresses, request carriers, name parts, address parts, database row text and bound values. */
const MONITORING_PII_KEY =
  /^(ip|ip_?address|client_?ip|remote_?addr(?:ess)?|x-forwarded-for|x-real-ip|cf-connecting-ip|true-client-ip|forwarded|cookies|set-cookie|query_?string|query|body|raw_?body|request_?body|response_?body|first_?name|last_?name|full_?name|user_?name|sobrenome|city|cidade|zip|zip_?code|postal_?code|detail|parameters|params|bindings)$/i;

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
/**
 * A cookie or session pair quoted in text (`sessionid=...`, `JSESSIONID=...`, `connect.sid=...`).
 * Linear by construction: the name pattern is anchored at the start of a run of name characters
 * (so no start position inside a run is tried) and has no nested quantifier; whether the name
 * is secret-bearing is decided afterwards on the matched text.
 */
const NAME_EQUALS = /(?<![\w.-])[\w.-]+=/g;
const SESSION_NAME = /session|cookie|csrf|xsrf|(?:^|[._-])sid$/i;
const PAIR_VALUE = /[^\s;&"',]+/y;

/** `name=value` pairs whose name carries a session or cookie secret keep the name and lose the value. */
function redactSessionPairs(input: string): string {
  let out = '';
  let last = 0;
  for (const match of input.matchAll(NAME_EQUALS)) {
    if (match.index < last || !SESSION_NAME.test(match[0].slice(0, -1))) continue;
    const valueStart = match.index + match[0].length;
    PAIR_VALUE.lastIndex = valueStart;
    const value = PAIR_VALUE.exec(input);
    if (value === null) continue;
    out += input.slice(last, valueStart) + REDACTED;
    last = valueStart + value[0].length;
  }
  return out + input.slice(last);
}
/** Postgres echoes the offending row (names, addresses) and the offending key value in its error text. */
const FAILING_ROW = /(Failing row contains)[\s\S]*$/i;
const KEY_VALUE = /(Key \([^)]*\)=)\([^)]*\)/gi;
/** Candidate IPv6 runs; `isIpv6` decides, so times (12:34:56) and stack positions (loader:12:3) stay. */
const IPV6_CANDIDATE = /(?<![\w:.\/])[0-9a-f:]+(?:\.\d{1,3}){0,3}(?![\w:])/gi;
const LOOSE_CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g;
const IPV4 = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;

const HEX_GROUP = /^[0-9a-f]{1,4}$/i;

function isIpv6(candidate: string): boolean {
  let text = candidate;
  if (text.includes('.')) {
    // v4-mapped / NAT64 tail: the dotted quad stands for two groups.
    const mapped = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
    if (mapped === null || mapped[2].split('.').some((octet) => Number(octet) > 255)) return false;
    text = `${mapped[1]}0:0`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return false;
  const groups = halves.map((half) => (half === '' ? [] : half.split(':')));
  if (!groups.flat().every((group) => HEX_GROUP.test(group))) return false;
  const count = groups.reduce((sum, half) => sum + half.length, 0);
  return halves.length === 2 ? count >= 1 && count <= 7 : count === 8;
}

function redactIpv6(input: string): string {
  return input.replace(IPV6_CANDIDATE, (candidate) => (isIpv6(candidate) ? REDACTED : candidate));
}

/** Where one string is cut before any pattern runs: the patterns are quadratic on long runs. */
const MAX_STRING = 4096;
/** The cut is pulled back to a token boundary found in this many trailing characters, else this many are dropped. */
const BOUNDARY_WINDOW = 256;
/** Total characters one event may spend on pattern work; past it every string becomes the marker. */
const MAX_CHARS = 200_000;
const TRUNCATED = '[Truncated]';
/** Characters no CPF, e-mail, phone or IP contains, so cutting there never splits one. */
const TOKEN_BOUNDARY = /[\s"'`,;()[\]{}<>|\\]/;

/** `input` cut to `MAX_STRING`, trimmed back to a boundary so a half CPF or e-mail is never left, plus the marker. */
function truncate(input: string): string {
  if (input.length <= MAX_STRING) return input;
  let cut = MAX_STRING;
  if (!TOKEN_BOUNDARY.test(input.charAt(MAX_STRING))) {
    const floor = MAX_STRING - BOUNDARY_WINDOW;
    let at = MAX_STRING - 1;
    while (at >= floor && !TOKEN_BOUNDARY.test(input.charAt(at))) at -= 1;
    cut = at >= floor ? at : floor;
  }
  return `${input.slice(0, cut)}${TRUNCATED}`;
}

function scrubString(input: string, walk: Walk): string {
  if (walk.chars >= MAX_CHARS) return TRUNCATED;
  walk.chars += Math.min(input.length, MAX_STRING);
  const cut = truncate(input);
  // The marker is appended after the patterns have run, never fed to them.
  if (cut === input) return scrubShort(input);
  return `${scrubShort(cut.slice(0, cut.length - TRUNCATED.length))}${TRUNCATED}`;
}

function scrubShort(input: string): string {
  const withoutQuery = input.replace(ABSOLUTE_URL_QUERY, '$1').replace(RELATIVE_URL_QUERY, '$1');
  const withoutRows = withoutQuery.replace(FAILING_ROW, `$1 ${REDACTED}`).replace(KEY_VALUE, `$1${REDACTED}`);
  return redactSessionPairs(redact(redactIpv6(withoutRows)))
    .replace(LOOSE_CPF, REDACTED)
    .replace(IPV4, REDACTED);
}

/** The tracker's own identifiers: 32 or 16 lowercase hex (event, trace, span), or a UUID (debug id, internal user id). */
const ID_SHAPE = /^(?:[0-9a-f]{32}|[0-9a-f]{16}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
/** Build ids (`code_id`) are hex of any length the platform uses. */
const CODE_ID_SHAPE = /^[0-9a-f]{16,64}$/;

/** A string that is exactly an id passes untouched; anything else in an id position is scrubbed like any text. */
function idOrScrub(value: string, walk: Walk, shape: RegExp = ID_SHAPE): string {
  return shape.test(value) ? value : scrubString(value, walk);
}

/**
 * Epoch milliseconds are 13 digits, so a timestamp stored as an integer under
 * a neutral key in `extra` is redacted too (accepted: it is not worth telling
 * it from a CPF or CNPJ stored as a number). The event's own `timestamp`
 * fields, line and column numbers are exempt where they are read.
 */
function scrubNumber(value: number): number | string {
  if (!Number.isSafeInteger(value)) return value;
  const digits = String(Math.abs(value)).length;
  return digits >= 10 && digits <= 14 ? REDACTED : value;
}

function isPiiKey(key: string, value: unknown): boolean {
  return isSensitiveKey(key, value) || MONITORING_PII_KEY.test(key) || SECRET_LIKE_KEY.test(key);
}

type Walk = { ancestors: WeakSet<object>; nodes: number; chars: number };

function newWalk(): Walk {
  return { ancestors: new WeakSet(), nodes: 0, chars: 0 };
}

function isError(value: object): value is Error {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';
}

function errorFields(error: Error): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...error, name: error.name, message: error.message };
  if (typeof error.stack === 'string') fields.stack = error.stack;
  if (error.cause !== undefined) fields.cause = error.cause;
  return fields;
}

/** A key that scrubbed to the same text as an earlier one gets a suffix, so no value is lost to a collision. */
function uniqueKey(into: Record<string, unknown>, key: string): string {
  if (!Object.hasOwn(into, key)) return key;
  let n = 2;
  while (Object.hasOwn(into, `${key}#${n}`)) n += 1;
  return `${key}#${n}`;
}

const NO_KEYS: ReadonlySet<string> = new Set();
const TRACE_ID_KEYS: ReadonlySet<string> = new Set(['trace_id', 'span_id', 'parent_span_id']);
const IMAGE_ID_KEYS: ReadonlySet<string> = new Set(['debug_id', 'code_id']);
const BREADCRUMB_ID_KEYS: ReadonlySet<string> = new Set(['event_id']);
const TIMESTAMP_KEYS: ReadonlySet<string> = new Set(['timestamp', 'start_timestamp']);

/** Shallow copy of `source` where `idKeys` hold ids (kept when they are exactly one), everything else scrubbed by value. */
function scrubWithIds(
  source: unknown,
  idKeys: ReadonlySet<string>,
  walk: Walk,
  exempt: ReadonlySet<string> = NO_KEYS,
  shapes: Record<string, RegExp> = {},
): unknown {
  if (!isRecord(source)) return scrubValue(source, walk, 1, true);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === '__proto__' || key === 'vars') continue;
    let scrubbedValue: unknown;
    if (idKeys.has(key) && typeof value === 'string') scrubbedValue = idOrScrub(value, walk, shapes[key]);
    else if (exempt.has(key) && typeof value === 'number') scrubbedValue = value;
    else if (isPiiKey(key, value)) scrubbedValue = REDACTED;
    else scrubbedValue = scrubValue(value, walk, 2, true);
    out[uniqueKey(out, scrubString(key, walk))] = scrubbedValue;
  }
  return out;
}

function scrubObject(source: object, walk: Walk, depth: number, byKey: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    // `vars` are a stack frame's local variables: arbitrary application data.
    if (key === '__proto__' || key === 'vars') continue;
    const scrubbedValue = byKey && isPiiKey(key, value) ? REDACTED : scrubValue(value, walk, depth + 1, byKey);
    out[uniqueKey(out, scrubString(key, walk))] = scrubbedValue;
  }
  return out;
}

function scrubValue(value: unknown, walk: Walk, depth: number, byKey: boolean): unknown {
  if (typeof value === 'string') return scrubString(value, walk);
  if (typeof value === 'number') return scrubNumber(value);
  if (value === null || value === undefined || typeof value === 'boolean') return value;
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

function scrubRequest(request: unknown, walk: Walk): Record<string, unknown> | undefined {
  if (!isRecord(request)) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof request.url === 'string') out.url = scrubString(request.url.split(/[?#]/, 1)[0] ?? '', walk);
  if (typeof request.method === 'string') out.method = request.method;
  if (isRecord(request.headers)) {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (ALLOWED_REQUEST_HEADERS.has(name.toLowerCase()) && typeof value === 'string') {
        headers[name] = scrubString(value, walk);
      }
    }
    out.headers = headers;
  }
  return out;
}

/** Only the internal id of the user survives: never e-mail, name, username or IP. */
function scrubUser(user: unknown, walk: Walk): Record<string, unknown> | undefined {
  if (!isRecord(user)) return undefined;
  const { id } = user;
  if (typeof id === 'string') return { id: idOrScrub(id, walk) };
  if (typeof id === 'number') return { id };
  return {};
}

function scrubContexts(contexts: unknown, walk: Walk): unknown {
  if (!isRecord(contexts)) return scrubValue(contexts, walk, 1, true);
  const out: Record<string, unknown> = {};
  for (const [name, context] of Object.entries(contexts)) {
    out[name] =
      name === 'trace'
        ? scrubWithIds(context, TRACE_ID_KEYS, walk)
        : scrubValue(context, walk, 2, !STRUCTURAL_CONTEXTS.has(name));
  }
  return out;
}

function scrubDebugMeta(debugMeta: unknown, walk: Walk): unknown {
  if (!isRecord(debugMeta) || !Array.isArray(debugMeta.images)) return scrubValue(debugMeta, walk, 1, true);
  const { images, ...rest } = debugMeta;
  return {
    ...(scrubValue(rest, walk, 2, true) as Record<string, unknown>),
    images: images.map((image: unknown) =>
      scrubWithIds(image, IMAGE_ID_KEYS, walk, NO_KEYS, { code_id: CODE_ID_SHAPE }),
    ),
  };
}

function scrubEventUnsafe(event: Event): Record<string, unknown> {
  const walk = newWalk();
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    switch (key) {
      case 'request': {
        const request = scrubRequest(value, walk);
        if (request !== undefined) out.request = request;
        break;
      }
      case 'user': {
        const user = scrubUser(value, walk);
        if (user !== undefined) out.user = user;
        break;
      }
      case 'sdk':
        out.sdk = scrubValue(value, walk, 1, false);
        break;
      case 'event_id':
        out.event_id = typeof value === 'string' ? idOrScrub(value, walk) : scrubValue(value, walk, 1, true);
        break;
      case 'timestamp':
      case 'start_timestamp':
        out[key] = typeof value === 'number' ? value : scrubValue(value, walk, 1, true);
        break;
      case 'breadcrumbs':
        out.breadcrumbs = Array.isArray(value)
          ? value.map((crumb: unknown) => scrubWithIds(crumb, BREADCRUMB_ID_KEYS, walk, TIMESTAMP_KEYS))
          : scrubValue(value, walk, 1, true);
        break;
      case 'debug_meta':
        out.debug_meta = scrubDebugMeta(value, walk);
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
    const scrubbed = scrubWithIds(breadcrumb, BREADCRUMB_ID_KEYS, newWalk(), TIMESTAMP_KEYS);
    return isRecord(scrubbed) ? scrubbed : null;
  } catch {
    return dropped('breadcrumb');
  }
}
