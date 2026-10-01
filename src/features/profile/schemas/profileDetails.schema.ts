import { z } from 'zod';
import { baseRegisterSchema } from '@/schemas/auth.schema';

/**
 * The identity + main-address fields a buyer needs before buying — shared by
 * `/completar-perfil` and the sign-up information step so the two forms can't
 * validate differently (`complete-profile-page-redesign` D2).
 */
export const profileDetailsSchema = baseRegisterSchema.pick({
  cpf: true,
  phone: true,
  cep: true,
  street: true,
  number: true,
  complement: true,
  neighborhood: true,
  city: true,
  state: true,
});

export type ProfileDetailsValues = z.infer<typeof profileDetailsSchema>;
