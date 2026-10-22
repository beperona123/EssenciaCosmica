import type { z } from 'zod';
import { ExternalServiceError } from './errors';
import { logError } from './log';

/**
 * Parses a provider response — real or mocked — against its response
 * contract (`environment-tiers` D5). A real response that violates it fails
 * loudly as an `ExternalServiceError` instead of being passed on partially
 * parsed; a mock that violates it fails the same way, so the test suite
 * catches mock drift.
 */
export function parseProviderResponse<S extends z.ZodType>(provider: string, schema: S, data: unknown): z.infer<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || '(raiz)').join(', ');
    logError(provider, `resposta fora do contrato esperado: ${fields}`);
    // Internal only — reaches a client as generic copy (`user-safe-error-messages` D5).
    throw new ExternalServiceError(`Resposta inesperada da ${provider} (campos: ${fields}).`);
  }
  return parsed.data;
}
