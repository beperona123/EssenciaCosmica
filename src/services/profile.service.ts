import crypto from 'crypto';
import { db } from '@/prisma/db';
import { NotFoundError, AuthorizationError } from '@/lib/errors';
import { hashPassword, comparePassword } from '@/lib/auth/password';
import { AddressService } from '@/services/address.service';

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

  static async createOrUpdateMainAddress(userId: string, addressData: { cep: string; street: string; number: string; complement?: string; district: string; city: string; state: string }) {
    await AddressService.assertMatchesCep(addressData);
    const existingMain = await db.orm.public.Address.where({ userId, isMain: true }).first();

    if (existingMain) {
      return await db.orm.public.Address.where({ id: existingMain.id }).update(addressData);
    } else {
      return await db.orm.public.Address.create({
          id: crypto.randomUUID(),
          ...addressData,
          userId,
          isMain: true
      });
    }
  }
}
