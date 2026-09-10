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
 * Physical shipping footprint + fiscal classification. Required on every product
 * from `product-physical-and-fiscal-attributes` onward — the single per-product
 * source the shipping quote (packing + carrier) and NF-e emission consume.
 *
 * On create / in the form these arrive as strings, so the numeric members
 * coerce; on partial update they are plain typed optionals that reject `null`
 * (unlike the descriptive fields, a physical/fiscal value cannot be cleared).
 */
const positiveIntFromInput = z.coerce
  .number({ message: 'Deve ser um número inteiro positivo' })
  .int('Deve ser um número inteiro positivo')
  .positive('Deve ser um número inteiro positivo');

const originCodeFromInput = z.coerce
  .number({ message: 'Origem deve ser um código de 0 a 8' })
  .int('Origem deve ser um código de 0 a 8')
  .min(0, 'Origem deve ser um código de 0 a 8')
  .max(8, 'Origem deve ser um código de 0 a 8');

const ncmSchema = z.string().regex(/^\d{8}$/, 'NCM deve ter 8 dígitos');
const cfopSchema = z.string().regex(/^\d{4}$/, 'CFOP deve ter 4 dígitos');
const unidadeComercialSchema = z
  .string()
  .trim()
  .min(1, 'Unidade comercial é obrigatória')
  .max(6, 'Unidade comercial deve ter no máximo 6 caracteres');

const physicalFiscalCreateFields = {
  weightGrams: positiveIntFromInput,
  heightMm: positiveIntFromInput,
  widthMm: positiveIntFromInput,
  lengthMm: positiveIntFromInput,
  ncm: ncmSchema,
  cfop: cfopSchema,
  originCode: originCodeFromInput,
  unidadeComercial: unidadeComercialSchema,
};

const positiveInt = z
  .number({ message: 'Deve ser um número inteiro positivo' })
  .int('Deve ser um número inteiro positivo')
  .positive('Deve ser um número inteiro positivo');

const physicalFiscalUpdateFields = {
  weightGrams: positiveInt.optional(),
  heightMm: positiveInt.optional(),
  widthMm: positiveInt.optional(),
  lengthMm: positiveInt.optional(),
  ncm: ncmSchema.optional(),
  cfop: cfopSchema.optional(),
  originCode: z
    .number({ message: 'Origem deve ser um código de 0 a 8' })
    .int('Origem deve ser um código de 0 a 8')
    .min(0, 'Origem deve ser um código de 0 a 8')
    .max(8, 'Origem deve ser um código de 0 a 8')
    .optional(),
  unidadeComercial: unidadeComercialSchema.optional(),
};

/**
 * Create payload. `price` and `stock` are intentionally absent — they are
 * defaulted to 0 and owned by the `admin-batches` capability. The physical /
 * fiscal group is required.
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
  ...physicalFiscalCreateFields,
});

export type ProductCreateInput = z.infer<typeof productCreateSchema>;

/**
 * Partial update: every field optional. The descriptive fields may be cleared
 * to null; the physical / fiscal fields may not (no `.nullable()`), and when
 * present are validated by the same rules as on create.
 */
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
  ...physicalFiscalUpdateFields,
});

export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

/**
 * Form values for `ProductForm`. `category` is a plain non-empty string here —
 * it starts empty before the operator picks one, and the Select only ever
 * offers `PRODUCT_CATEGORIES` values. The enum itself is enforced server-side
 * by `productCreateSchema` / `productUpdateSchema`. The physical / fiscal group
 * is entered as text and validated for shape here; the API coerces the numbers.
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
  weightGrams: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  heightMm: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  widthMm: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  lengthMm: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  ncm: ncmSchema,
  cfop: cfopSchema,
  originCode: z.string().regex(/^[0-8]$/, 'Origem deve ser um código de 0 a 8'),
  unidadeComercial: unidadeComercialSchema,
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
