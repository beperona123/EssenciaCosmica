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
 * `logWarn` that can never throw, for a call site inside an error path or a webhook response, where a broken
 * log (a closed stdout, a redaction failure) must not change what the caller receives.
 *
 * Documented exception to "never swallow errors" (`error-handling.md`): the failure being swallowed is the
 * log write itself, so there is nothing left to report it to. It leaves one plain constant line on stderr
 * (never the prefix, message or error, which could carry the very data that broke the write) and, if even
 * that fails, nothing.
 */
export function logWarnSafe(prefix: string, message: string): void {
  try {
    logWarn(prefix, message);
  } catch {
    try {
      console.error('[Log] failed to write a warning');
    } catch {
      // Nowhere left to write: the caller's response is the contract, the log is not.
    }
  }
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
