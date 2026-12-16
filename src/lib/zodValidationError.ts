import type { z } from 'zod';
import { ValidationError } from './errors';

// Usa a primeira mensagem do schema como resumo sem concatenar erros e agrupa detalhes por caminho pontilhado ('' para raiz)
export function validationErrorFromZod(error: z.ZodError, message?: string): ValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.');
    (fields[key] ??= []).push(issue.message);
  }
  return new ValidationError(message ?? error.issues[0]?.message ?? 'Dados inválidos.', { fields });
}
