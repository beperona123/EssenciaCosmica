const SENSITIVE_KEY_PATTERN =
  /^(token|accesstoken|refreshtoken|idtoken|password|senha|secret|apikey|api-key|authorization|webhooksecret|cookie|brcode|pixcode|qrcode|brcodebase64|xml|requestpayloadjson|cpf|cnpj|email|phone|telefone|name|nome|recipientname|street|logradouro|number|complement|district|neighborhood|bairro|address|endereco|cep)$/i;

const QUERY_SECRET_PATTERN =
  /([?&]?(?:webhookSecret|secret|token|accessToken|refreshToken|api_key|apiKey|password|senha)=)([^&\s"']+)/gi;

const JSON_STRING_SECRET_PATTERN =
  /("(?:token|accessToken|refreshToken|idToken|password|senha|secret|apiKey|api-key|authorization|webhookSecret|cookie|brCode|pixCode|qrCode|brCodeBase64|xml|requestPayloadJson|cpf|cnpj|email|phone|telefone|name|nome|recipientName|street|logradouro|number|complement|district|neighborhood|bairro|address|endereco|cep)"\s*:\s*)"(?:\\.|[^"\\])*"/gi;

/** Same keys as above, value opened but never closed: a provider body cut by the cap in the middle of the value. */
const JSON_STRING_SECRET_TAIL_PATTERN =
  /("(?:token|accessToken|refreshToken|idToken|password|senha|secret|apiKey|api-key|authorization|webhookSecret|cookie|brCode|pixCode|qrCode|brCodeBase64|xml|requestPayloadJson|cpf|cnpj|email|phone|telefone|name|nome|recipientName|street|logradouro|number|complement|district|neighborhood|bairro|address|endereco|cep)"\s*:\s*)"(?:\\(?!\n {2,}at )[\s\S]|[^"\\\n]|\n(?! {2,}at ))*\\?(?=\n {2,}at |$)/i;

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_COLUMN_PATTERN = /Key \((\w+)\)=\(.*?\)/g;
const JWT_PATTERN =
  /(?<![a-zA-Z0-9_-])eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g;
const EMAIL_PATTERN =
  /(?<![a-zA-Z0-9_.+-])[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/g;
const CNPJ_PATTERN = /(?:\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{14}\b)/g;
const CPF_PATTERN = /(?:\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{11}\b)/g;
const PHONE_PATTERN =
  /(?:\+55[\s-]?)?(?:\(?\d{2}\)?[\s-]?)?9\d{4}[-\s]?\d{4}\b|(?:\+55[\s-]?)?\(?\d{2}\)?[\s-]?\d{4}[-\s]?\d{4}\b/g;

export function isSensitiveKey(key: string, value: unknown): boolean {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return true;
  }
  if (/^code$/i.test(key)) {
    return typeof value === 'string' && /^\d{6}$/.test(value.trim());
  }
  if (/^otp$/i.test(key)) {
    return true;
  }
  return false;
}

function redactString(input: string): string {
  const trimmed = input.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed: unknown = JSON.parse(input);
      return JSON.stringify(redact(parsed));
    } catch {
      // Fall through to regex-based string redaction if not valid JSON
    }
  }

  return input
    .replace(KEY_COLUMN_PATTERN, 'Key ($1)=([REDACTED])')
    .replace(QUERY_SECRET_PATTERN, '$1[REDACTED]')
    .replace(JSON_STRING_SECRET_PATTERN, '$1"[REDACTED]"')
    .replace(JSON_STRING_SECRET_TAIL_PATTERN, '$1"[REDACTED]')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[REDACTED]')
    .replace(EMAIL_PATTERN, '[REDACTED]')
    .replace(CNPJ_PATTERN, '[REDACTED]')
    .replace(CPF_PATTERN, '[REDACTED]')
    .replace(PHONE_PATTERN, '[REDACTED]');
}

/** `Error.cause` levels projected before the rest becomes `[TRUNCATED]` (same class of bound as `serializeError`). */
const MAX_ERROR_DEPTH = 4;

/**
 * Safe projection of an `Error` met inside a value being redacted: the `serializeError` allow-list
 * (name, message, code, statusCode, stack) and the cause, never the error's other own fields (an
 * `AxiosError.config.data` holds a request body).
 */
function projectError(error: Error, seen: WeakSet<object>, depth: number): unknown {
  if (depth >= MAX_ERROR_DEPTH) {
    return '[TRUNCATED]';
  }
  if (seen.has(error)) {
    return '[CIRCULAR]';
  }
  seen.add(error);
  const fields = error as Error & { code?: unknown; statusCode?: unknown };
  const out: Record<string, unknown> = { name: error.name, message: redactString(error.message) };
  if (fields.code !== undefined) out.code = redactNode(fields.code, seen, depth);
  if (fields.statusCode !== undefined) out.statusCode = fields.statusCode;
  if (typeof error.stack === 'string') out.stack = redactString(error.stack);
  if (error.cause !== undefined) out.cause = redactNode(error.cause, seen, depth + 1);
  return out;
}

/** Longest string kept in a log line; same cap as the Sentry scrubber. Masking runs first, so a cut never exposes part of a secret. */
const MAX_LOG_STRING = 4096;

function capString(text: string): string {
  if (text.length <= MAX_LOG_STRING) return text;
  return `${text.slice(0, MAX_LOG_STRING)}…[cortado ${text.length - MAX_LOG_STRING} caracteres]`;
}

function redactNode(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === 'string') {
    return capString(redactString(value));
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Error) {
    return projectError(value, seen, depth);
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactNode(item, seen, depth));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k, v) ? '[REDACTED]' : redactNode(v, seen, depth);
  }
  return out;
}

/**
 * Masks personal data and secrets by key name at any depth, guards against cycles,
 * and masks known sensitive patterns (CPF, CNPJ, e-mail, phone, JWT, Bearer, query params, etc.)
 * inside strings (`log-hygiene` D1).
 *
 * An `Error` met at any depth comes back as its allow-list projection (name, message, code,
 * statusCode, stack, cause, each redacted; cause chain capped at 4 levels, repeats `[CIRCULAR]`),
 * still typed as `T` for compatibility: callers must not read `instanceof Error` on a redacted value.
 */
export function redact<T>(value: T, seen = new WeakSet<object>()): T {
  return redactNode(value, seen, 0) as T;
}

/**
 * Serializes an error using a strict allow-list of diagnostic fields (`log-hygiene` D1).
 * Leaves out driver detail, rejected recipients and unknown fields; `provider` (status, redacted capped body,
 * and a `cause` projected through `redact`) is kept.
 * Recursively serializes cause up to depth, with each error serialized at most once.
 */
export function serializeError(
  error: unknown,
  depth = 3,
  visited = new WeakSet<object>()
): Record<string, unknown> {
  if (error === null || error === undefined) {
    return {};
  }
  if (typeof error !== 'object') {
    return { message: redact(String(error)) };
  }
  if (visited.has(error)) {
    return {};
  }
  visited.add(error);

  const errObj = error as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (error instanceof Error) {
    out.name =
      typeof errObj.name === 'string' && errObj.name !== 'Error'
        ? errObj.name
        : (error.constructor?.name || error.name);
  } else if (
    typeof errObj.name === 'string' &&
    (errObj.name === 'error' || /^[A-Z][A-Za-z0-9_]*Error$/.test(errObj.name))
  ) {
    out.name = errObj.name;
  }

  if (typeof errObj.message === 'string') {
    out.message = redact(errObj.message);
  } else if (error instanceof Error) {
    out.message = redact(error.message);
  }

  if (errObj.code !== undefined) {
    out.code = errObj.code;
  }
  if (errObj.sqlState !== undefined) {
    out.sqlState = errObj.sqlState;
  }
  if (errObj.constraint !== undefined) {
    out.constraint = errObj.constraint;
  }
  if (errObj.table !== undefined) {
    out.table = errObj.table;
  }
  if (errObj.column !== undefined) {
    out.column = errObj.column;
  }
  if (errObj.responseCode !== undefined) {
    out.responseCode = errObj.responseCode;
  }
  if (errObj.command !== undefined) {
    out.command = errObj.command;
  }
  if (errObj.statusCode !== undefined) {
    out.statusCode = errObj.statusCode;
  }
  if (typeof errObj.stack === 'string') {
    out.stack = redact(errObj.stack);
  }
  if (errObj.provider !== undefined) {
    out.provider = redact(errObj.provider);
  }

  if (errObj.cause !== undefined && depth > 0) {
    if (typeof errObj.cause === 'object' && errObj.cause !== null) {
      if (!visited.has(errObj.cause)) {
        out.cause = serializeError(errObj.cause, depth - 1, visited);
      }
    } else {
      out.cause = redact(errObj.cause);
    }
  }

  Object.defineProperty(out, 'toString', {
    value() {
      return JSON.stringify(this);
    },
    enumerable: false,
    configurable: true,
    writable: true,
  });

  return out;
}
