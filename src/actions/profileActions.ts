'use server';

import { ProfileService } from '@/services/profile.service';
import { AuthService } from '@/services/auth.service';
import { AddressService } from '@/services/address.service';
import { getUserAction } from './authActions';
import { ValidationError } from '@/lib/errors';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { updatePersonalDataSchema, changePasswordSchema } from '@/schemas/profile.schema';
import { db } from '@/prisma/db';
import { ACCESS_TOKEN_MAX_AGE, sessionCookieOptions } from '@/lib/auth/sessionCookie';
import { profileDetailsSchema } from '@/features/profile/schemas/profileDetails.schema';

/**
 * Reads the signed-in user's own personal fields for the profile form. The JWT
 * payload only carries `firstName`/`role`, so the full name / phone / cpf / email
 * come from the `User` row.
 */
export async function getProfileAction(): Promise<
  | { data: { firstName: string; lastName: string; email: string; phone: string; cpf: string } }
  | { error: string }
> {
  try {
    const auth = (await getUserAction()) as { userId?: string } | null;
    if (!auth?.userId) {
      return { error: 'Não autenticado' };
    }
    const user = await db.orm.public.User.where({ id: auth.userId }).first();
    if (!user) {
      return { error: 'Perfil não encontrado' };
    }
    const parts = (user.name ?? '').trim().split(/\s+/);
    return {
      data: {
        firstName: parts[0] ?? '',
        lastName: parts.slice(1).join(' '),
        email: user.email,
        phone: user.phone ?? '',
        cpf: user.cpf ?? '',
      },
    };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export async function updatePersonalDataAction(data: { name: string; phone: string; cpf?: string }) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new Error('Não autenticado');
    }

    // Validações com Zod
    const parseResult = updatePersonalDataSchema.safeParse(data);
    if (!parseResult.success) {
      const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
      throw new ValidationError(errorMessages);
    }
    const validatedData = parseResult.data;

    await ProfileService.updatePersonalData(user.userId, {
      name: validatedData.name,
      phone: validatedData.phone,
    });

    revalidatePath('/perfil');
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function changePasswordAction(oldPassword: string, newPassword: string) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new Error('Não autenticado');
    }

    const parseResult = changePasswordSchema.safeParse({ oldPassword, newPassword });
    if (!parseResult.success) {
      const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
      throw new ValidationError(errorMessages);
    }
    const validatedData = parseResult.data;

    await ProfileService.changePassword(user.userId, validatedData.oldPassword, validatedData.newPassword);

    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function completeProfileAction(data: { cpf: string; phone: string; address: { cep: string; street: string; number: string; complement?: string; neighborhood: string; city: string; state: string } }) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new Error('Não autenticado');
    }

    // Same schema as the /completar-perfil form, so a direct call can't store
    // data the form would refuse (complete-profile-page-redesign D2).
    const parsed = profileDetailsSchema.safeParse({ cpf: data?.cpf, phone: data?.phone, ...data?.address });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues.map((issue) => issue.message).join(', '));
    }
    const details = parsed.data;

    // Before any write: a CEP rejection must not leave cpf/phone saved
    // without an address (address-cep-autofill D3).
    await AddressService.assertMatchesCep({ cep: details.cep, city: details.city, state: details.state });

    await ProfileService.updatePersonalData(user.userId, {
      phone: details.phone,
    });

    await db.orm.public.User.where({ id: user.userId }).update({
      cpf: details.cpf
    });

    await ProfileService.createOrUpdateMainAddress(user.userId, {
      cep: details.cep,
      street: details.street,
      number: details.number,
      complement: details.complement,
      district: details.neighborhood,
      city: details.city,
      state: details.state
    });

    // Reissue the access token now that cpf/phone/address are all on file, so
    // the `/carrinho` edge gate (which reads the JWT only) sees the profile as
    // complete on the very next request instead of waiting out the old
    // token's 15-minute window (design D4). No refresh-token rotation, no new
    // Session row — this is a claim update on an already-valid session.
    const accessToken = await AuthService.reissueAccessToken(user.userId);
    const cookieStore = await cookies();
    cookieStore.set('accessToken', accessToken, sessionCookieOptions(ACCESS_TOKEN_MAX_AGE));

    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[completeProfileAction] failed:', message);
    return { error: message };
  }
}
