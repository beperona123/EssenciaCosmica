import { z } from 'zod';
import { passwordSchema, validateCPF } from './auth.schema';

export const updatePersonalDataSchema = z.object({
  name: z.string().min(3, 'Nome muito curto'),
  phone: z.string().regex(/^\(\d{2}\)\s\d{4,5}-\d{4}$/, 'Telefone inválido'),
  cpf: z.string().regex(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/, 'Formato de CPF inválido').refine(validateCPF, 'CPF inválido').optional(),
});

export const changePasswordSchema = z.object({
  oldPassword: z.string().min(1, 'Senha atual é obrigatória'),
  newPassword: passwordSchema.shape.password,
});

/** Same trimming and format rule as the sign-up e-mail field (`emailSchema`). */
export const requestEmailChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Senha atual é obrigatória'),
  newEmail: z.string().trim().email('E-mail inválido'),
});

export const confirmEmailChangeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Digite o código de 6 dígitos'),
});
