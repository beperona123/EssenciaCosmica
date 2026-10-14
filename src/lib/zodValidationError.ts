import type { z } from 'zod';
import { ValidationError } from './errors';

/**
 * A `ValidationError` for a failed `safeParse`: a short summary as the
 * message, each field's own messages in `details.fields` (keyed by dotted
 * path, `''` for the payload itself). Raw validator output is never joined
 * into the message (`user-safe-error-messages` D4).
 */
export function validationErrorFromZod(error: z.ZodError, message = 'Dados inválidos.'): ValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.');
    (fields[key] ??= []).push(issue.message);
  }
  return new ValidationError(message, { fields });
}
