'use server';

import { ProfileService } from '@/services/profile.service';
import { getUserAction } from './authActions';
import { ValidationError } from '@/lib/errors';
import { revalidatePath } from 'next/cache';

export async function updatePersonalDataAction(data: { name: string; phone: string; cpf?: string }) {
  try {
    const user = await getUserAction() as any;
    if (!user || !user.userId) {
      throw new Error('Não autenticado');
    }

    // Validações básicas
    if (!data.name || data.name.length < 3) {
      throw new ValidationError('Nome muito curto');
    }
    if (!data.phone || data.phone.length < 10) {
      throw new ValidationError('Telefone inválido');
    }

    await ProfileService.updatePersonalData(user.userId, {
      name: data.name,
      phone: data.phone,
    });

    revalidatePath('/perfil');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function changePasswordAction(oldPassword: string, newPassword: string) {
  try {
    const user = await getUserAction() as any;
    if (!user || !user.userId) {
      throw new Error('Não autenticado');
    }

    if (newPassword.length < 8) {
      throw new ValidationError('Nova senha muito curta');
    }

    await ProfileService.changePassword(user.userId, oldPassword, newPassword);

    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}
