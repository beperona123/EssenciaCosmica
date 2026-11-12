import { z } from 'zod';

/**
 * `Product.categoryId` — the id of an admin-managed `Category`. The schema only
 * checks shape; the routes verify it names an existing, *active* category via
 * `assertActiveCategory` (`src/services/products/category.service.ts`).
 *
 * Contract: `openspec/specs/admin-products/spec.md`, `openspec/specs/product-categories/spec.md`.
 */
const categoryIdSchema = z.string().trim().min(1, 'Categoria é obrigatória');

/** Optional free-text descriptive fields shared by create and update. */
const optionalText = (maxLen = 160) => z.string().trim().max(maxLen, `Máximo de ${maxLen} caracteres`).optional();

/**
 * One aroma-note entry — `Product.aromaNotesJson` is a list of these,
 * replacing the storefront mock's separate `aromas`/`sensoryExperience`
 * fields with a single structure (design D6).
 */
const aromaNoteSchema = z.object({
  name: z.string().trim().min(1, 'Nome da nota é obrigatório').max(60, 'Nome da nota deve ter no máximo 60 caracteres'),
  description: z.string().trim().min(1, 'Descrição da nota é obrigatória').max(200, 'Descrição da nota deve ter no máximo 200 caracteres'),
});

/**
 * The ten descriptive fields mandatory on every product (design D1,
 * `product-content-completeness`; joined by `netWeight` per
 * `product-storefront-net-weight`) — required and non-empty on create;
 * on update, present-but-optional (may be omitted) but never `.nullable()`,
 * since a required field cannot be cleared — matching the physical/fiscal
 * group's convention.
 */
const requiredText = (msg: string, maxLen = 1000) =>
  z.string().trim().min(1, msg).max(maxLen, `Máximo de ${maxLen} caracteres`);

const descriptiveExtrasCreateFields = {
  netWeight: requiredText('Peso líquido é obrigatório', 30),
  aromaNotesJson: z.array(aromaNoteSchema).min(1, 'Ao menos uma nota de aroma é obrigatória'),
  ritualPrePhrase: requiredText('Introdução do ritual é obrigatória', 200),
  ritualPhrase: requiredText('Frase do ritual é obrigatória', 300),
  ritualComplementaryText: requiredText('Texto complementar do ritual é obrigatório', 500),
  precautions: requiredText('Precauções são obrigatórias', 1000),
  compositionInci: requiredText('Composição (INCI) é obrigatória', 1000),
};

const descriptiveExtrasUpdateFields = {
  netWeight: requiredText('Peso líquido é obrigatório', 30).optional(),
  aromaNotesJson: z
    .array(aromaNoteSchema)
    .min(1, 'Ao menos uma nota de aroma é obrigatória')
    .optional(),
  ritualPrePhrase: requiredText('Introdução do ritual é obrigatória', 200).optional(),
  ritualPhrase: requiredText('Frase do ritual é obrigatória', 300).optional(),
  ritualComplementaryText: requiredText('Texto complementar do ritual é obrigatório', 500).optional(),
  precautions: requiredText('Precauções são obrigatórias', 1000).optional(),
  compositionInci: requiredText('Composição (INCI) é obrigatória', 1000).optional(),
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
  name: z.string().trim().min(1, 'Nome é obrigatório').max(120, 'Nome deve ter no máximo 120 caracteres'),
  categoryId: categoryIdSchema,
  description: z.string().trim().min(1, 'Descrição é obrigatória').max(2000, 'Descrição deve ter no máximo 2000 caracteres'),
  subtitle: optionalText(160),
  ingredients: requiredText('Composição é obrigatória', 1000),
  volume: requiredText('Volume é obrigatório', 30),
  ritualGuidance: requiredText('Modo de uso é obrigatório', 1000),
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
  name: z.string().trim().min(1, 'Nome é obrigatório').max(120, 'Nome deve ter no máximo 120 caracteres').optional(),
  categoryId: categoryIdSchema.optional(),
  description: z.string().trim().min(1, 'Descrição é obrigatória').max(2000, 'Descrição deve ter no máximo 2000 caracteres').optional(),
  subtitle: z.string().trim().max(160, 'Subtítulo deve ter no máximo 160 caracteres').nullable().optional(),
  ingredients: requiredText('Composição é obrigatória', 1000).optional(),
  volume: requiredText('Volume é obrigatório', 30).optional(),
  ritualGuidance: requiredText('Modo de uso é obrigatório', 1000).optional(),
  ...descriptiveExtrasUpdateFields,
  ...physicalFiscalUpdateFields,
});

export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

/**
 * Form values for `ProductForm`. `categoryId` starts empty before the operator
 * picks one; the Select only offers active categories fetched from
 * `/api/admin/categories?active=true`, and the route re-checks it server-side.
 * The physical / fiscal group is entered as text and validated for shape here;
 * the API coerces the numbers.
 */
export const productFormSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(120, 'Nome deve ter no máximo 120 caracteres'),
  categoryId: z.string().min(1, 'Categoria é obrigatória'),
  description: z.string().min(1, 'Descrição é obrigatória').max(2000, 'Descrição deve ter no máximo 2000 caracteres'),
  subtitle: z.string().max(160, 'Subtítulo deve ter no máximo 160 caracteres').optional(),
  ingredients: z.string().min(1, 'Composição é obrigatória').max(1000, 'Composição deve ter no máximo 1000 caracteres'),
  volume: z.string().min(1, 'Volume é obrigatório').max(30, 'Volume deve ter no máximo 30 caracteres'),
  netWeight: z.string().min(1, 'Peso líquido é obrigatório').max(30, 'Peso líquido deve ter no máximo 30 caracteres'),
  ritualGuidance: z.string().min(1, 'Modo de uso é obrigatório').max(1000, 'Modo de uso deve ter no máximo 1000 caracteres'),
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
  ritualPrePhrase: z.string().min(1, 'Introdução do ritual é obrigatória').max(200, 'Máximo de 200 caracteres'),
  ritualPhrase: z.string().min(1, 'Frase do ritual é obrigatória').max(300, 'Máximo de 300 caracteres'),
  ritualComplementaryText: z.string().min(1, 'Texto complementar do ritual é obrigatório').max(500, 'Máximo de 500 caracteres'),
  precautions: z.string().min(1, 'Precauções são obrigatórias').max(1000, 'Máximo de 1000 caracteres'),
  compositionInci: z.string().min(1, 'Composição (INCI) é obrigatória').max(1000, 'Máximo de 1000 caracteres'),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
