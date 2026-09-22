import { z } from 'zod';

/**
 * Admin category payloads — shared by the `/api/admin/categories` routes and the
 * `/admin/categories` screen's form.
 *
 * Contract: `openspec/specs/product-categories/spec.md`.
 */
/**
 * A product's category name is embedded in the PIX charge description, which
 * AbacatePay only accepts as letters, digits, spaces and `, . - ( )` (see
 * `pixDescriptionSchema` in `src/services/payments/abacatepay.service.ts`).
 */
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

/** `CategoryForm` values — `sortOrder` arrives from a number input as text. */
export const categoryFormSchema = z.object({
  name: categoryName,
  sortOrder: z.coerce.number({ message: 'Ordem deve ser um número inteiro' }).int('Ordem deve ser um número inteiro'),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;
