import { redact, serializeError } from './redact';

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
