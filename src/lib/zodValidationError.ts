import type { z } from 'zod';
import { ValidationError } from './errors';

/**
 * A `ValidationError` for a failed `safeParse`: one field's own pt-BR message
 * (the schema's copy, so the form still says what to fix) as the summary
 * unless `message` is given, and each field's messages in `details.fields`
 * (keyed by dotted path, `''` for the payload itself). Several issues are
 * never joined into one string (`user-safe-error-messages` D4). Server
 * Actions use it too; `toActionError` passes only the summary on.
 */
export function validationErrorFromZod(error: z.ZodError, message?: string): ValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.');
    (fields[key] ??= []).push(issue.message);
  }
  return new ValidationError(message ?? error.issues[0]?.message ?? 'Dados inválidos.', { fields });
}
