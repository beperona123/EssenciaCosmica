import { z } from 'zod';

/**
 * Fixed list of Brazilian state codes. `ShippingRule` has exactly one row per
 * state — no create/delete routes — so this is the single source of truth for
 * validating `state` on the bulk-update payload and for backfilling missing
 * rows on read.
 *
 * Contract: `openspec/specs/admin-shipping/spec.md`.
 */
export const BRAZILIAN_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS',
  'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC',
  'SP', 'SE', 'TO',
] as const;

export type BrazilianState = (typeof BRAZILIAN_STATES)[number];

export const brazilianStateSchema = z.enum(BRAZILIAN_STATES, {
  message: 'Estado inválido',
});

const nonNegativePrice = z.number({ message: 'Preço deve ser um número' }).nonnegative('Preço não pode ser negativo');

/** `PATCH /api/admin/shipping` — bulk upsert by unique `state`. */
export const shippingBulkUpdateSchema = z.object({
  updates: z.array(
    z.object({
      state: brazilianStateSchema,
      price: nonNegativePrice,
      isActive: z.boolean().optional(),
    }),
  ),
});

/** `PATCH /api/admin/shipping/[id]` — single-rule price / active flag update. */
export const shippingSingleUpdateSchema = z.object({
  price: nonNegativePrice.optional(),
  isActive: z.boolean().optional(),
});
