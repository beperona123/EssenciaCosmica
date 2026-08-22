import { z } from 'zod';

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
  zipCode: z.string().length(9, 'CEP inválido'),
  street: z.string().min(3, 'Rua inválida'),
  number: z.string().min(1, 'Número é obrigatório'),
  complement: z.string().optional(),
  neighborhood: z.string().min(2, 'Bairro inválido'),
  city: z.string().min(2, 'Cidade inválida'),
  state: z.string().length(2, 'Estado inválido'),
  isMain: z.boolean(),
});

export type AddressData = z.infer<typeof addressSchema>;
