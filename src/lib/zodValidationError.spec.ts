/**
 * `validationErrorFromZod` — one field's own pt-BR message as the summary (so
 * the form still says what to fix), every field's messages in `details`, and
 * never several issues joined into one string (`user-safe-error-messages` D4).
 */
import { z } from 'zod';
import { ValidationError } from './errors';
import { validationErrorFromZod } from './zodValidationError';

const schema = z.object({
  cpf: z.string().min(11, 'CPF inválido'),
  address: z.object({ cep: z.string().min(8, 'CEP inválido') }),
});

function failure(data: unknown) {
  const parsed = schema.safeParse(data);
  if (parsed.success) throw new Error('expected a validation failure');
  return parsed.error;
}

describe('validationErrorFromZod', () => {
  it('uses the first field\'s own message as the summary and keeps every field in details', () => {
    const error = validationErrorFromZod(failure({ cpf: '1', address: { cep: '1' } }));

    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe('CPF inválido');
    expect(error.details).toEqual({ fields: { cpf: ['CPF inválido'], 'address.cep': ['CEP inválido'] } });
  });

  it('never joins several issues into the message', () => {
    expect(validationErrorFromZod(failure({ cpf: '1', address: { cep: '1' } })).message).not.toContain(',');
  });

  it('an explicit summary wins', () => {
    expect(validationErrorFromZod(failure({ cpf: '1', address: { cep: '1' } }), 'Email e código são obrigatórios').message).toBe(
      'Email e código são obrigatórios',
    );
  });
});
