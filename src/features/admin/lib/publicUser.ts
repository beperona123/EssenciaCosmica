import { formatCpf } from '@/lib/cpf';

// Allowlist de campos de cliente para endpoints admin (nunca expõe passwordHash ou novas colunas sensíveis)

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  cpf: string | null;
  authProvider: string;
  role: string;
  createdAt: string | Date;
  updatedAt: string | Date;
}

type UserLike = PublicUser & Record<string, unknown>;

export function toPublicUser(user: UserLike): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    cpf: user.cpf ? formatCpf(user.cpf) : null,
    authProvider: user.authProvider,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
