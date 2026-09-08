import { z } from 'zod';

/**
 * Fixed category list for `Product`. Kept here as the single source of truth
 * for the create/update API routes and the admin `ProductForm` select.
 *
 * Contract: `openspec/specs/admin-products/spec.md`.
 */
export const PRODUCT_CATEGORIES = [
  'Óleo',
  'Blend',
  'Essência',
  'Hidratante',
  'Sérum',
  'Kit',
  'Outro',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const productCategorySchema = z.enum(PRODUCT_CATEGORIES, {
  message: 'Categoria inválida',
});

/** Optional free-text descriptive fields shared by create and update. */
const optionalText = z.string().trim().optional();

/**
 * Create payload. `price` and `stock` are intentionally absent — they are
 * defaulted to 0 and owned by the `admin-batches` capability.
 */
export const productCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nome é obrigatório'),
  category: productCategorySchema,
  tarotCard: z.string().trim().min(1, 'Tarot Card é obrigatório'),
  description: z.string().trim().min(1, 'Descrição é obrigatória'),
  subtitle: optionalText,
  ingredients: optionalText,
  volume: optionalText,
  fragrance: optionalText,
  ritualGuidance: optionalText,
});

export type ProductCreateInput = z.infer<typeof productCreateSchema>;

/** Partial update: every field optional; the descriptive fields may be cleared to null. */
export const productUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Nome é obrigatório').optional(),
  category: productCategorySchema.optional(),
  tarotCard: z.string().trim().min(1, 'Tarot Card é obrigatório').optional(),
  description: z.string().trim().min(1, 'Descrição é obrigatória').optional(),
  subtitle: z.string().trim().nullable().optional(),
  ingredients: z.string().trim().nullable().optional(),
  volume: z.string().trim().nullable().optional(),
  fragrance: z.string().trim().nullable().optional(),
  ritualGuidance: z.string().trim().nullable().optional(),
});

export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

/**
 * Form values for `ProductForm`. `category` is a plain non-empty string here —
 * it starts empty before the operator picks one, and the Select only ever
 * offers `PRODUCT_CATEGORIES` values. The enum itself is enforced server-side
 * by `productCreateSchema` / `productUpdateSchema`.
 */
export const productFormSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  category: z.string().min(1, 'Categoria é obrigatória'),
  tarotCard: z.string().min(1, 'Tarot Card é obrigatório'),
  description: z.string().min(1, 'Descrição é obrigatória'),
  subtitle: z.string().optional(),
  ingredients: z.string().optional(),
  volume: z.string().optional(),
  fragrance: z.string().optional(),
  ritualGuidance: z.string().optional(),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
