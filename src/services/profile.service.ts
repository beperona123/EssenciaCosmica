import crypto from 'crypto';
import { db } from '@/prisma/db';
import { NotFoundError, AuthorizationError, ValidationError } from '@/lib/errors';
import { RateLimiter } from '@/lib/rateLimiter';
import { hashPassword, comparePassword } from '@/lib/auth/password';
import { revokeAccessTokensIssuedBefore } from '@/lib/auth/jwt';
import { AuthService } from '@/services/auth.service';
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
  ibge?: string | null;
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
          ...(input.ibge !== undefined ? { ibge: input.ibge } : {}),
        },
        tx,
      );
    });
  }

  private static async passwordHashOf(userId: string): Promise<string> {
    const user = await db.orm.public.User.where({ id: userId }).first();
    if (!user) throw new NotFoundError('Usuário não encontrado');
    if (!user.passwordHash) throw new AuthorizationError('Usuário não tem senha (pode ser login social)');
    return user.passwordHash;
  }

  /**
   * Step 1 of the password change (`profile-security-password-flow` S1): only
   * checks the current password, with the login's limits (5 per account, 15
   * per IP, 15 minutes), so the form can stay on step 1 when it is wrong.
   */
  static async verifyCurrentPassword(userId: string, passwordRaw: string, ip?: string): Promise<void> {
    await RateLimiter.check({
      prefix: 'password_verify',
      ip,
      identifier: userId,
      ipLimit: 15,
      identifierLimit: 5,
      windowSeconds: 900,
    });
    const passwordHash = await this.passwordHashOf(userId);
    if (!(await comparePassword(passwordRaw, passwordHash))) {
      throw new AuthorizationError('Senha atual incorreta');
    }
    await RateLimiter.reset('password_verify', userId);
  }

  /**
   * Changes the password and ends every other session of the account (`auth`
   * "Credential changes end the account's other sessions"): their refresh
   * sessions are deleted with the change and every access token issued until
   * now is refused. The session `currentRefreshToken` belongs to is kept; the
   * caller hands that device a fresh access token.
   */
  static async changePassword(
    userId: string,
    oldPasswordRaw: string,
    newPasswordRaw: string,
    currentRefreshToken?: string,
  ) {
    const passwordHash = await this.passwordHashOf(userId);

    const isMatch = await comparePassword(oldPasswordRaw, passwordHash);
    if (!isMatch) {
      throw new AuthorizationError('Senha atual incorreta');
    }
    // S2: reusing the current password is not a change.
    if (await comparePassword(newPasswordRaw, passwordHash)) {
      throw new ValidationError('A nova senha precisa ser diferente da atual.');
    }

    const newHash = await hashPassword(newPasswordRaw);
    await db.transaction(async (tx) => {
      await tx.orm.public.User.where({ id: userId }).update({ passwordHash: newHash });
      await AuthService.deleteOtherSessions(userId, currentRefreshToken, tx);
    });
    await revokeAccessTokensIssuedBefore(userId);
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
      ibge?: string | null;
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
