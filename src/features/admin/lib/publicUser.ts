import { formatCpf } from '@/lib/cpf';

/**
 * Projection for the admin customer endpoints. Support and operations need to
 * identify a customer and see their contact details — never their credential
 * material. Whitelisting fields here keeps `passwordHash` (and any column added
 * to `User` later) out of every admin customer response.
 *
 * Contract: `openspec/specs/admin-customers/spec.md` — "no PII beyond what
 * support needs (no password hash, no raw tokens)".
 */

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
