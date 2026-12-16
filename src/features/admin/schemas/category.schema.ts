import { z } from 'zod';

// Nome da categoria entra na descrição da cobrança Pix da AbacatePay, que rejeita pontuação fora desta allowlist
const PIX_SAFE_TEXT = /^[\p{L}\p{N}\s,.\-()]*$/u;

const categoryName = z
  .string()
  .trim()
  .min(1, 'Nome é obrigatório')
  .max(60, 'Nome deve ter no máximo 60 caracteres')
  .regex(PIX_SAFE_TEXT, 'Use apenas letras, números, espaços e , . - ( )');
const sortOrder = z.number().int('Ordem deve ser um número inteiro');

export const categoryCreateSchema = z.object({
  name: categoryName,
  sortOrder: sortOrder.optional(),
});

export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;

export const categoryUpdateSchema = z.object({
  name: categoryName.optional(),
  isActive: z.boolean().optional(),
  sortOrder: sortOrder.optional(),
});

export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>;

export const categoryFormSchema = z.object({
  name: categoryName,
  sortOrder: z.coerce.number({ message: 'Ordem deve ser um número inteiro' }).int('Ordem deve ser um número inteiro'),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;
