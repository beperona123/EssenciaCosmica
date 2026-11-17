import { z } from 'zod';
import { addressTextField, cepField, numberField, ufSchema } from '@/schemas/address.schema';

export const validateCPF = (cpf: string): boolean => {
  cpf = cpf.replace(/[^\d]+/g, "");
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  let rest: number;
  for (let i = 1; i <= 9; i++) sum += parseInt(cpf.substring(i - 1, i)) * (11 - i);
  rest = (sum * 10) % 11;
  if (rest === 10 || rest === 11) rest = 0;
  if (rest !== parseInt(cpf.substring(9, 10))) return false;
  sum = 0;
  for (let i = 1; i <= 10; i++) sum += parseInt(cpf.substring(i - 1, i)) * (12 - i);
  rest = (sum * 10) % 11;
  if (rest === 10 || rest === 11) rest = 0;
  if (rest !== parseInt(cpf.substring(10, 11))) return false;
  return true;
};

/**
 * Any printable, non-alphanumeric ASCII symbol counts as a special character
 * (`#` included). Shared with `PasswordRequirements` so the live checklist and
 * the Zod rule never disagree (`auth-terms-and-entry-fixes` D4).
 */
export const PASSWORD_SPECIAL_CHAR_REGEX = /[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]/;

// A senha deve ter no mínimo 8 caracteres, uma maiúscula, uma minúscula, um número e um caractere especial.
const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])[\x21-\x7E]{8,}$/;

const AGREE_TO_TERMS_MESSAGE = 'Você deve aceitar os termos de uso e a política de privacidade';

/**
 * Required acceptance of the Terms of Use and Privacy Policy on every sign-up
 * path: a form's unticked `false` is a valid input, only `true` passes.
 */
export const agreeToTermsField = z
  .boolean({ error: AGREE_TO_TERMS_MESSAGE })
  .pipe(z.literal(true, { error: AGREE_TO_TERMS_MESSAGE }));


export const loginSchema = z.object({
  email: z.string().email('E-mail inválido').min(1, 'E-mail é obrigatório'),
  password: z.string().min(1, 'Senha é obrigatória'),
});

export const baseRegisterSchema = z.object({
  firstName: z.string().min(1, 'Nome é obrigatório'),
  lastName: z.string().min(1, 'Sobrenome é obrigatório'),
  phone: z.string().regex(/^\(\d{2}\)\s\d{4,5}-\d{4}$/, 'Telefone inválido'),
  cpf: z.string().regex(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/, 'Formato de CPF inválido').refine(validateCPF, 'CPF inválido'),
  cep: cepField,
  street: addressTextField('Rua é obrigatória'),
  number: numberField,
  neighborhood: addressTextField('Bairro é obrigatório'),
  complement: z.string().optional(),
  password: z.string().regex(passwordRegex, 'A senha deve conter pelo menos 8 caracteres, uma letra maiúscula, uma minúscula, um número e um caractere especial'),
  confirmPassword: z.string().min(1, 'Confirmação de senha é obrigatória'),
  agreeToTerms: agreeToTermsField,
  receiveNews: z.boolean().optional(),
  city: addressTextField('Cidade é obrigatória'),
  state: ufSchema,
});

export const registerSchema = baseRegisterSchema.refine((data) => data.password === data.confirmPassword, {
  message: "As senhas não coincidem",
  path: ["confirmPassword"],
});

export const resetSchema = baseRegisterSchema.pick({
  password: true,
  confirmPassword: true,
}).refine((data) => data.password === data.confirmPassword, {
  message: "As senhas não coincidem",
  path: ["confirmPassword"],
});

export const backendRegisterSchema = z.object({
  registerToken: z.string().optional(),
  agreeToTerms: agreeToTermsField,
  email: z.string().email('E-mail inválido'),
  password: z.string().regex(passwordRegex, 'A senha deve conter pelo menos 8 caracteres, uma letra maiúscula, uma minúscula, um número e um caractere especial'),
  name: z.string().min(2, 'Nome inválido'),
  phone: z.string().regex(/^\(\d{2}\)\s\d{4,5}-\d{4}$/, 'Telefone inválido'),
  cpf: z.string().regex(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/, 'Formato de CPF inválido').refine(validateCPF, 'CPF inválido'),
  address: z.object({
    cep: cepField,
    street: addressTextField('Rua é obrigatória'),
    number: numberField,
    district: addressTextField('Bairro é obrigatório'),
    complement: z.string().trim().optional(),
    city: addressTextField('Cidade é obrigatória'),
    state: ufSchema,
  }),
});

export const emailSchema = z.object({
  email: z.string().email('E-mail inválido'),
});

export const emailCodeSchema = z.object({
  email: z.string().email('E-mail inválido'),
  code: z.string().min(6, 'Código inválido'),
});

export const passwordSchema = z.object({
  password: z.string().regex(passwordRegex, 'A senha deve conter pelo menos 8 caracteres, uma letra maiúscula, uma minúscula, um número e um caractere especial'),
});
