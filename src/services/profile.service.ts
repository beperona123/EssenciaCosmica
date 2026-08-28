import { prisma } from '@/lib/prisma';
import { NotFoundError, AuthorizationError } from '@/lib/errors';
import { hashPassword, comparePassword } from '@/lib/auth/password';

export class ProfileService {
  
  static async updatePersonalData(userId: string, data: { name?: string; phone?: string }) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError('Usuário não encontrado');

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name && { name: data.name }),
        ...(data.phone && { phone: data.phone }),
      }
    });

    return updated;
  }

  static async changePassword(userId: string, oldPasswordRaw: string, newPasswordRaw: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError('Usuário não encontrado');
    if (!user.passwordHash) throw new AuthorizationError('Usuário não tem senha (pode ser login social)');

    const isMatch = await comparePassword(oldPasswordRaw, user.passwordHash);
    if (!isMatch) {
      throw new AuthorizationError('Senha atual incorreta');
    }

    const newHash = await hashPassword(newPasswordRaw);
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newHash }
    });
  }
}
