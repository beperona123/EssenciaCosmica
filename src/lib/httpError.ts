/**
 * Extracts the `{ error: string }` message this app's `apiHandler`
 * (`src/lib/api-handler.ts`) puts on a failed response body, from the
 * `AxiosError` a frontend `axios` call throws on that response. Falls back to
 * `fallback` for a network error (no `response`) or an unexpected shape.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const response = (err as { response?: { data?: { error?: string } } } | undefined)?.response;
  return response?.data?.error ?? fallback;
}

/**
 * The stable `code` `apiHandler` puts next to `error` (`OTP_EXPIRED`,
 * `TOO_MANY_REQUESTS`, …). Screens branch on this, never on message text.
 * `undefined` for a network error or a body without a code.
 */
export function apiErrorCode(err: unknown): string | undefined {
  const code = (err as { response?: { data?: { code?: unknown } } } | undefined)?.response?.data?.code;
  return typeof code === 'string' ? code : undefined;
}

/** `true` when `err` carries an HTTP response (as opposed to a network error). */
export function hasErrorResponse(err: unknown): boolean {
  return (err as { response?: unknown } | undefined)?.response !== undefined;
}

/** The HTTP status of the response `err` carries, if any. */
export function errorStatus(err: unknown): number | undefined {
  return (err as { response?: { status?: number } } | undefined)?.response?.status;
}
