import { z } from 'zod';

/**
 * Admin category payloads — shared by the `/api/admin/categories` routes and the
 * `/admin/categories` screen's form.
 *
 * Contract: `openspec/specs/product-categories/spec.md`.
 */
const categoryName = z.string().trim().min(1, 'Nome é obrigatório').max(60, 'Nome deve ter no máximo 60 caracteres');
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
