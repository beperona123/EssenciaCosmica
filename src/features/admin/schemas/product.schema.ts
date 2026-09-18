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
 * One aroma-note entry — `Product.aromaNotesJson` is a list of these,
 * replacing the storefront mock's separate `aromas`/`sensoryExperience`
 * fields with a single structure (design D6).
 */
const aromaNoteSchema = z.object({
  name: z.string().trim().min(1, 'Nome da nota é obrigatório'),
  description: z.string().trim().min(1, 'Descrição da nota é obrigatória'),
});

/**
 * The ten descriptive fields mandatory on every product (design D1,
 * `product-content-completeness`; joined by `netWeight` per
 * `product-storefront-net-weight`) — required and non-empty on create;
 * on update, present-but-optional (may be omitted) but never `.nullable()`,
 * since a required field cannot be cleared — matching the physical/fiscal
 * group's convention.
 */
const requiredText = (msg: string) => z.string().trim().min(1, msg);

const descriptiveExtrasCreateFields = {
  netWeight: requiredText('Peso líquido é obrigatório'),
  aromaNotesJson: z.array(aromaNoteSchema).min(1, 'Ao menos uma nota de aroma é obrigatória'),
  ritualPrePhrase: requiredText('Introdução do ritual é obrigatória'),
  ritualPhrase: requiredText('Frase do ritual é obrigatória'),
  ritualComplementaryText: requiredText('Texto complementar do ritual é obrigatório'),
  precautions: requiredText('Precauções são obrigatórias'),
  compositionInci: requiredText('Composição (INCI) é obrigatória'),
};

const descriptiveExtrasUpdateFields = {
  netWeight: requiredText('Peso líquido é obrigatório').optional(),
  aromaNotesJson: z
    .array(aromaNoteSchema)
    .min(1, 'Ao menos uma nota de aroma é obrigatória')
    .optional(),
  ritualPrePhrase: requiredText('Introdução do ritual é obrigatória').optional(),
  ritualPhrase: requiredText('Frase do ritual é obrigatória').optional(),
  ritualComplementaryText: requiredText('Texto complementar do ritual é obrigatório').optional(),
  precautions: requiredText('Precauções são obrigatórias').optional(),
  compositionInci: requiredText('Composição (INCI) é obrigatória').optional(),
};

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
  ingredients: requiredText('Composição é obrigatória'),
  volume: requiredText('Volume é obrigatório'),
  fragrance: optionalText,
  ritualGuidance: requiredText('Modo de uso é obrigatório'),
  ...descriptiveExtrasCreateFields,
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
  ingredients: requiredText('Composição é obrigatória').optional(),
  volume: requiredText('Volume é obrigatório').optional(),
  fragrance: z.string().trim().nullable().optional(),
  ritualGuidance: requiredText('Modo de uso é obrigatório').optional(),
  ...descriptiveExtrasUpdateFields,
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
  ingredients: z.string().min(1, 'Composição é obrigatória'),
  volume: z.string().min(1, 'Volume é obrigatório'),
  netWeight: z.string().min(1, 'Peso líquido é obrigatório'),
  fragrance: z.string().optional(),
  ritualGuidance: z.string().min(1, 'Modo de uso é obrigatório'),
  weightGrams: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  heightMm: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  widthMm: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  lengthMm: z.string().regex(/^[1-9]\d*$/, 'Deve ser um número inteiro positivo'),
  ncm: ncmSchema,
  cfop: cfopSchema,
  originCode: z.string().regex(/^[0-8]$/, 'Origem deve ser um código de 0 a 8'),
  unidadeComercial: unidadeComercialSchema,
  // At least one real (non-blank) aroma-note row is mandatory (design D1) —
  // ProductForm's "can't remove the last row" guard already keeps at least
  // one row present; this closes the gap where that one row could still be
  // left blank and pass submission.
  aromaNotesJson: z.array(aromaNoteSchema).min(1, 'Ao menos uma nota de aroma é obrigatória'),
  ritualPrePhrase: z.string().min(1, 'Introdução do ritual é obrigatória'),
  ritualPhrase: z.string().min(1, 'Frase do ritual é obrigatória'),
  ritualComplementaryText: z.string().min(1, 'Texto complementar do ritual é obrigatório'),
  precautions: z.string().min(1, 'Precauções são obrigatórias'),
  compositionInci: z.string().min(1, 'Composição (INCI) é obrigatória'),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
