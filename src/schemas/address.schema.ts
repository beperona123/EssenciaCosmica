import { z } from 'zod';

export const addressSchema = z.object({
  cep: z.string().regex(/^\d{5}-\d{3}$/, 'CEP inválido'),
  street: z.string().min(1, 'Rua é obrigatória'),
  number: z.string().min(1, 'Número é obrigatório').regex(/^\d+$/, 'Apenas números'),
  district: z.string().min(1, 'Bairro é obrigatório').regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/, 'Apenas letras'),
  complement: z.string().optional(),
  city: z.string().min(1, 'Cidade é obrigatória').regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/, 'Apenas letras'),
  state: z.string().min(2, 'Estado é obrigatório').max(2, 'Apenas a sigla do estado').regex(/^[A-Za-z]+$/, 'Apenas letras'),
  isMain: z.boolean().optional(),
});

export const updateAddressSchema = addressSchema.partial();
