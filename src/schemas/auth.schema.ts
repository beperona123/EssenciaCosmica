import { z } from 'zod';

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

// A senha deve ter no mínimo 8 caracteres, uma maiúscula, uma minúscula, um número e um caractere especial.
const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;


export const loginSchema = z.object({
  email: z.string().email('E-mail inválido').min(1, 'E-mail é obrigatório'),
  password: z.string().min(1, 'Senha é obrigatória'),
});

export const baseRegisterSchema = z.object({
  firstName: z.string().min(1, 'Nome é obrigatório'),
  lastName: z.string().min(1, 'Sobrenome é obrigatório'),
  phone: z.string().regex(/^\(\d{2}\)\s\d{4,5}-\d{4}$/, 'Telefone inválido'),
  cpf: z.string().regex(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/, 'Formato de CPF inválido').refine(validateCPF, 'CPF inválido'),
  cep: z.string().regex(/^\d{5}-\d{3}$/, 'CEP inválido'),
  street: z.string().min(1, 'Rua é obrigatória'),
  number: z.string().min(1, 'Número é obrigatório').regex(/^\d+$/, 'Apenas números'),
  neighborhood: z.string().min(1, 'Bairro é obrigatório').regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/, 'Apenas letras'),
  complement: z.string().optional(),
  password: z.string().regex(passwordRegex, 'A senha deve conter pelo menos 8 caracteres, uma letra maiúscula, uma minúscula, um número e um caractere especial'),
  confirmPassword: z.string().min(1, 'Confirmação de senha é obrigatória'),
  agreeToTerms: z.boolean().refine(val => val === true, 'Você deve aceitar os termos de uso'),
  receiveNews: z.boolean().optional(),
  city: z.string().min(1, 'Cidade é obrigatória').regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/, 'Apenas letras'),
  state: z.string().min(2, 'Estado é obrigatório').max(2, 'Apenas a sigla do estado').regex(/^[A-Za-z]+$/, 'Apenas letras'),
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
  email: z.string().email('E-mail inválido'),
  password: z.string().regex(passwordRegex, 'A senha deve conter pelo menos 8 caracteres, uma letra maiúscula, uma minúscula, um número e um caractere especial'),
  name: z.string().min(2, 'Nome inválido'),
  phone: z.string().regex(/^\(\d{2}\)\s\d{4,5}-\d{4}$/, 'Telefone inválido'),
  cpf: z.string().regex(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/, 'Formato de CPF inválido').refine(validateCPF, 'CPF inválido'),
  address: z.object({
    cep: z.string().regex(/^\d{5}-\d{3}$/, 'CEP inválido'),
    street: z.string().min(1, 'Rua é obrigatória'),
    number: z.string().min(1, 'Número é obrigatório').regex(/^\d+$/, 'Apenas números'),
    district: z.string().min(1, 'Bairro é obrigatório').regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/, 'Apenas letras'),
    complement: z.string().optional(),
    city: z.string().min(1, 'Cidade é obrigatória').regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/, 'Apenas letras'),
    state: z.string().min(2, 'Estado é obrigatório').max(2, 'Apenas a sigla do estado').regex(/^[A-Za-z]+$/, 'Apenas letras'),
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
