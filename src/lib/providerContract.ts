import type { z } from 'zod';
import { ExternalServiceError } from './errors';
import { logError } from './log';

// Valida respostas reais e mocks contra o contrato do provedor para detectar drift nos testes e falhar como ExternalServiceError
export function parseProviderResponse<S extends z.ZodType>(provider: string, schema: S, data: unknown): z.infer<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || '(raiz)').join(', ');
    logError(provider, `resposta fora do contrato esperado: ${fields}`);
    throw new ExternalServiceError(`Resposta inesperada da ${provider} (campos: ${fields}).`);
  }
  return parsed.data;
}
