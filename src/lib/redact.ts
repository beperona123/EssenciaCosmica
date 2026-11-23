const SENSITIVE_KEY_PATTERN =
  /^(token|accesstoken|refreshtoken|idtoken|password|senha|secret|apikey|api-key|authorization|webhooksecret|cookie|brcode|pixcode|qrcode|brcodebase64|xml|requestpayloadjson|cpf|cnpj|email|phone|telefone|name|nome|recipientname|street|logradouro|number|complement|district|neighborhood|bairro|address|endereco|cep)$/i;

const QUERY_SECRET_PATTERN =
  /([?&]?(?:webhookSecret|secret|token|accessToken|refreshToken|api_key|apiKey|password|senha)=)([^&\s"']+)/gi;

const JSON_STRING_SECRET_PATTERN =
  /("(?:token|accessToken|refreshToken|idToken|password|senha|secret|apiKey|api-key|authorization|webhookSecret|cookie|brCode|pixCode|qrCode|brCodeBase64|xml|requestPayloadJson|cpf|cnpj|email|phone|telefone|name|nome|recipientName|street|logradouro|number|complement|district|neighborhood|bairro|address|endereco|cep)"\s*:\s*)"(?:\\.|[^"\\])*"/gi;

const KEY_COLUMN_PATTERN = /Key \((\w+)\)=\(.*?\)/g;
const JWT_PATTERN = /eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g;
const EMAIL_PATTERN = /[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/g;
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
    .replace(JWT_PATTERN, '[REDACTED]')
    .replace(EMAIL_PATTERN, '[REDACTED]')
    .replace(CNPJ_PATTERN, '[REDACTED]')
    .replace(CPF_PATTERN, '[REDACTED]')
    .replace(PHONE_PATTERN, '[REDACTED]');
}

/**
 * Masks personal data and secrets by key name at any depth, guards against cycles,
 * and masks known sensitive patterns (CPF, CNPJ, e-mail, phone, JWT, query params, etc.)
 * inside strings (`log-hygiene` D1).
 */
export function redact<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === 'string') {
    return redactString(value) as unknown as T;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Error) {
    return value;
  }
  if (seen.has(value)) {
    return '[CIRCULAR]' as unknown as T;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, seen)) as unknown as T;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(k, v)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redact(v, seen);
    }
  }
  return out as T;
}

/**
 * Serializes an error using a strict allow-list of diagnostic fields (`log-hygiene` D1).
 * Leaves out driver detail, rejected recipients, provider response bodies, and unknown fields.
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
