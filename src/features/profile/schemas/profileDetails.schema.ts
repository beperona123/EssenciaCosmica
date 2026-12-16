import { z } from 'zod';
import { agreeToTermsField, baseRegisterSchema } from '@/schemas/auth.schema';
import { addressTextField, cepField, numberField, ufSchema } from '@/schemas/address.schema';

// Compartilhado entre o formulário /completar-perfil e completeProfileAction no servidor
export const profileDetailsSchema = z.object({
  cpf: baseRegisterSchema.shape.cpf,
  phone: baseRegisterSchema.shape.phone,
  cep: cepField,
  street: addressTextField('Rua é obrigatória'),
  number: numberField,
  complement: z.string().trim().optional(),
  neighborhood: addressTextField('Bairro é obrigatório'),
  city: addressTextField('Cidade é obrigatória'),
  state: ufSchema,
});

export type ProfileDetailsValues = z.infer<typeof profileDetailsSchema>;

// Input booleano porque o checkbox começa desmarcado, mas apenas true passa na validação
export const completeProfileSchema = profileDetailsSchema.extend({ agreeToTerms: agreeToTermsField });

export type CompleteProfileValues = z.infer<typeof completeProfileSchema>;
