import { z } from 'zod';
import { addressTextField, cepField, numberField, ufSchema } from '@/schemas/address.schema';

export const personalInfoSchema = z.object({
  firstName: z.string().min(2, 'Nome deve ter no mínimo 2 caracteres'),
  lastName: z.string().min(2, 'Sobrenome deve ter no mínimo 2 caracteres'),
  cpf: z.string().length(14, 'CPF inválido'),
  phone: z.string().min(14, 'Telefone inválido'),
  email: z.string().email('E-mail inválido'),
});

export type PersonalInfoData = z.infer<typeof personalInfoSchema>;

export const addressSchema = z.object({
  id: z.string().optional(),
  zipCode: cepField,
  street: addressTextField('Rua é obrigatória'),
  number: numberField,
  complement: z.string().trim().optional(),
  neighborhood: addressTextField('Bairro é obrigatório'),
  city: addressTextField('Cidade é obrigatória'),
  state: ufSchema,
  isMain: z.boolean(),
});

export type AddressData = z.infer<typeof addressSchema>;
