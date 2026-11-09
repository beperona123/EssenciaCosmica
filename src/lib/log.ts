import { redact, serializeError } from './redact';

/**
 * Logs an expected, non-failure condition (e.g. a deliberately skipped send) with
 * prefix and redacted message. Calls console.warn exactly once — errors stay
 * reserved for real failures.
 */
export function logWarn(prefix: string, message: string): void {
  console.warn(`[${prefix}] ${redact(message)}`);
}

/**
 * Logs an error with prefix, message, and redacted serialized error fields (`log-hygiene` D2).
 * Calls console.error exactly once.
 */
export function logError(prefix: string, message: string, error?: unknown): void {
  const redactedMessage = redact(message);
  const header = `[${prefix}] ${redactedMessage}`;
  if (error !== undefined) {
    const serialized = serializeError(error);
    console.error(header, serialized);
  } else {
    console.error(header);
  }
}
