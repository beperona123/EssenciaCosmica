import crypto from 'crypto';
import { db } from '@/prisma/db';
import { NotFoundError, AuthorizationError } from '@/lib/errors';
import { hashPassword, comparePassword } from '@/lib/auth/password';
import { normalizeCpf } from '@/lib/cpf';
import { termsAcceptanceRecord } from '@/lib/legal/termsVersion';

type DbClient = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface CompleteProfileInput {
  /** Validated at the boundary (`completeProfileSchema`); recorded with its version. */
  agreeToTerms: true;
  cpf: string;
  phone: string;
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
}

export class ProfileService {
  
  static async updatePersonalData(userId: string, data: { name?: string; phone?: string }) {
    const user = await db.orm.public.User.where({ id: userId }).first();
    if (!user) throw new NotFoundError('Usuário não encontrado');

    const updated = await db.orm.public.User.where({ id: userId }).update({
        ...(data.name && { name: data.name }),
        ...(data.phone && { phone: data.phone }),
    });

    return updated;
  }

  static async completeProfile(userId: string, input: CompleteProfileInput) {
    const normalizedCpf = normalizeCpf(input.cpf);
    return await db.transaction(async (tx) => {
      const user = await tx.orm.public.User.where({ id: userId }).first();
      if (!user) throw new NotFoundError('Usuário não encontrado');

      await tx.orm.public.User.where({ id: userId }).update({
        phone: input.phone,
        cpf: normalizedCpf,
        ...termsAcceptanceRecord(),
      });

      await this.createOrUpdateMainAddress(
        userId,
        {
          cep: input.cep,
          street: input.street,
          number: input.number,
          complement: input.complement,
          district: input.neighborhood,
          city: input.city,
          state: input.state,
        },
        tx,
      );
    });
  }

  static async changePassword(userId: string, oldPasswordRaw: string, newPasswordRaw: string) {
    const user = await db.orm.public.User.where({ id: userId }).first();
    if (!user) throw new NotFoundError('Usuário não encontrado');
    if (!user.passwordHash) throw new AuthorizationError('Usuário não tem senha (pode ser login social)');

    const isMatch = await comparePassword(oldPasswordRaw, user.passwordHash);
    if (!isMatch) {
      throw new AuthorizationError('Senha atual incorreta');
    }

    const newHash = await hashPassword(newPasswordRaw);
    await db.orm.public.User.where({ id: userId }).update({ passwordHash: newHash });
  }

  static async createOrUpdateMainAddress(
    userId: string,
    addressData: {
      cep: string;
      street: string;
      number: string;
      complement?: string;
      district: string;
      city: string;
      state: string;
    },
    tx: DbClient = db,
  ) {
    const existingMain = await tx.orm.public.Address.where({ userId, isMain: true }).first();

    if (existingMain) {
      return await tx.orm.public.Address.where({ id: existingMain.id }).update(addressData);
    } else {
      return await tx.orm.public.Address.create({
          id: crypto.randomUUID(),
          ...addressData,
          userId,
          isMain: true
      });
    }
  }
}
