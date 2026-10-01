import { z } from 'zod';
import { baseRegisterSchema } from '@/schemas/auth.schema';
import { addressTextField, cepField, numberField, ufSchema } from '@/schemas/address.schema';

/**
 * The identity + main-address fields a buyer needs before buying, validated the
 * same way by the `/completar-perfil` form and by `completeProfileAction` on
 * the server (`complete-profile-page-redesign` D2). The address parts use the
 * rules every address form shares (`address-cep-autofill` D4).
 */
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
