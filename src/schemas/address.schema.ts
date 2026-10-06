import { z } from 'zod';
import { ufSchema } from '@/lib/constants/brazilian-states';

export { ufSchema };

/**
 * Field rules every address form and server schema shares
 * (`address-cep-autofill` D4), so they can't drift apart again.
 *
 * Text parts accept what real Brazilian addresses — and the CEP lookup's own
 * answers — contain: "Jardim Primavera II", "Santa Bárbara d'Oeste",
 * "Vila São José (Distrito)", "1º andar". Markup-ish characters stay out.
 */
const ADDRESS_TEXT = /^[\p{L}\p{N}\s'’().,ºª°/-]+$/u;
/** "S/N" (sem número), "12A", "Km 12" — not just digits. */
const ADDRESS_NUMBER = /^[\p{L}\p{N}\s/-]{1,10}$/u;

export const addressTextField = (requiredMessage: string) =>
  z.string().trim().min(1, requiredMessage).regex(ADDRESS_TEXT, 'Use apenas letras, números e pontuação comum');

export const numberField = z
  .string()
  .trim()
  .min(1, 'Número é obrigatório (use S/N se não houver)')
  .regex(ADDRESS_NUMBER, 'Número inválido (ex.: 123, 12A ou S/N)');

export const cepField = z.string().regex(/^\d{5}-\d{3}$/, 'CEP inválido');

export const addressSchema = z.object({
  cep: cepField,
  street: addressTextField('Rua é obrigatória'),
  number: numberField,
  district: addressTextField('Bairro é obrigatório'),
  complement: z.string().trim().optional(),
  city: addressTextField('Cidade é obrigatória'),
  state: ufSchema,
  isMain: z.boolean().optional(),
});

export const updateAddressSchema = addressSchema.partial();

/** The admin's corrected address when re-creating an order (unmasked CEP). */
export const correctedAddressSchema = addressSchema
  .omit({ cep: true, isMain: true })
  .extend({ cep: z.string().regex(/^\d{8}$/, 'CEP inválido') });
