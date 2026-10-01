import { z } from 'zod';
import { baseRegisterSchema } from '@/schemas/auth.schema';

const required = (message: string) => z.string().trim().min(1, message);

/**
 * The identity + main-address fields a buyer needs before buying, validated the
 * same way by the `/completar-perfil` form and by `completeProfileAction` on
 * the server (`complete-profile-page-redesign` D2).
 *
 * CPF, phone and CEP keep sign-up's format checks (the masked inputs produce
 * exactly those formats; CPF also checks its digits). The free-text address
 * parts only need to be present: real Brazilian addresses include "S/N",
 * "12A", "Embu-Guaçu", "Santa Bárbara d'Oeste" and "Jardim Primavera II",
 * which sign-up's letters-only / digits-only rules reject. Sign-up still uses
 * those stricter rules (its server schema enforces them too) — aligning it is a
 * follow-up.
 */
export const profileDetailsSchema = z.object({
  cpf: baseRegisterSchema.shape.cpf,
  phone: baseRegisterSchema.shape.phone,
  cep: baseRegisterSchema.shape.cep,
  street: required('Rua é obrigatória'),
  number: required('Número é obrigatório (use S/N se não houver)'),
  complement: z.string().optional(),
  neighborhood: required('Bairro é obrigatório'),
  city: required('Cidade é obrigatória'),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use a sigla do estado (ex.: SP)'),
});

export type ProfileDetailsValues = z.infer<typeof profileDetailsSchema>;
