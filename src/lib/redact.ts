const SECRET_KEY_PATTERN = /^(token|accesstoken|password|senha|secret|apikey|api-key|authorization|webhooksecret)$/i;

const QUERY_SECRET_PATTERN =
  /([?&]?(?:webhookSecret|secret|token|accessToken|api_key|apiKey|password|senha)=)([^&\s"']+)/gi;

const JSON_STRING_SECRET_PATTERN =
  /("(?:token|accessToken|password|senha|secret|apiKey|api-key|authorization|webhookSecret)"\s*:\s*)"(?:\\.|[^"\\])*"/gi;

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
    .replace(QUERY_SECRET_PATTERN, '$1[REDACTED]')
    .replace(JSON_STRING_SECRET_PATTERN, '$1"[REDACTED]"');
}

/**
 * Masks secrets by key name (`token`, `accessToken`, `password`, `senha`,
 * `secret`, `apiKey`, `api-key`, `authorization`) at any depth and masks
 * secret-looking query values or JSON fields inside strings (`provider-failure-diagnostics` D3).
 */
export function redact<T>(value: T): T {
  if (typeof value === 'string') {
    return redactString(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redact(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Error)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redact(v);
      }
    }
    return out as T;
  }
  return value;
}
