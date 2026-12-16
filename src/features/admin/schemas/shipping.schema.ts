import { z } from 'zod';

// Lista fixa das 27 UFs (uma linha de ShippingRule por estado, sem create/delete) usada em validação e backfill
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

export const shippingBulkUpdateSchema = z.object({
  updates: z.array(
    z.object({
      state: brazilianStateSchema,
      price: nonNegativePrice,
      isActive: z.boolean().optional(),
    }),
  ),
});

export const shippingSingleUpdateSchema = z.object({
  price: nonNegativePrice.optional(),
  isActive: z.boolean().optional(),
});
