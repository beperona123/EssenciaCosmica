'use server';

import { ProfileService } from '@/services/profile.service';
import { AuthService } from '@/services/auth.service';
import { AddressService } from '@/services/address.service';
import { getUserAction } from './authActions';
import { AuthenticationError } from '@/lib/errors';
import { validationErrorFromZod } from '@/lib/zodValidationError';
import { toActionError } from '@/lib/actionError';
import { cookies, headers } from 'next/headers';
import { updatePersonalDataSchema, changePasswordSchema, requestEmailChangeSchema, confirmEmailChangeSchema } from '@/schemas/profile.schema';
import { EmailChangeService } from '@/services/auth/emailChange.service';
import { getClientIp } from '@/lib/getClientIp';
import { z } from 'zod';
import { db } from '@/prisma/db';
import { ACCESS_TOKEN_MAX_AGE, sessionCookieOptions } from '@/lib/auth/sessionCookie';
import { completeProfileSchema } from '@/features/profile/schemas/profileDetails.schema';
import { formatCpf } from '@/lib/cpf';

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
        cpf: user.cpf ? formatCpf(user.cpf) : '',
      },
    };
  } catch (error) {
    return toActionError(error, 'getProfileAction');
  }
}

export async function updatePersonalDataAction(data: { name: string; phone: string; cpf?: string }) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new AuthenticationError('Não autenticado');
    }

    // Validações com Zod
    const parseResult = updatePersonalDataSchema.safeParse(data);
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }
    const validatedData = parseResult.data;

    await ProfileService.updatePersonalData(user.userId, {
      name: validatedData.name,
      phone: validatedData.phone,
    });

    return { success: true };
  } catch (error) {
    return toActionError(error, 'updatePersonalDataAction');
  }
}

export async function changePasswordAction(oldPassword: string, newPassword: string) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new AuthenticationError('Não autenticado');
    }

    const parseResult = changePasswordSchema.safeParse({ oldPassword, newPassword });
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }
    const validatedData = parseResult.data;

    await ProfileService.changePassword(user.userId, validatedData.oldPassword, validatedData.newPassword);

    return { success: true };
  } catch (error) {
    return toActionError(error, 'changePasswordAction');
  }
}

/**
 * Step 1 of the password change (`profile-security-password-flow` S1): checks
 * the current password only, so a wrong one keeps the buyer on step 1.
 */
export async function verifyCurrentPasswordAction(currentPassword: string) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new AuthenticationError('Não autenticado');
    }
    const parseResult = z.string().min(1, { error: 'Informe sua senha atual.' }).safeParse(currentPassword);
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }
    await ProfileService.verifyCurrentPassword(user.userId, parseResult.data, getClientIp({ headers: await headers() }));
    return { success: true };
  } catch (error) {
    return toActionError(error, 'verifyCurrentPasswordAction');
  }
}

/**
 * Step 1 of the e-mail change: checks the current password and sends a code to
 * the new address (profile "Change the account e-mail"). The answer is the same
 * whether or not that address already has an account.
 */
export async function requestEmailChangeAction(data: { currentPassword: string; newEmail: string }) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new AuthenticationError('Não autenticado');
    }

    const parseResult = requestEmailChangeSchema.safeParse(data);
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }

    await EmailChangeService.requestEmailChange(
      user.userId,
      parseResult.data,
      getClientIp({ headers: await headers() }),
    );

    return { success: true };
  } catch (error) {
    return toActionError(error, 'requestEmailChangeAction');
  }
}

/**
 * Step 2: the code sent to the new address replaces the account e-mail. The
 * session carries the user id, not the e-mail, so the buyer stays signed in.
 */
export async function confirmEmailChangeAction(data: { code: string }) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new AuthenticationError('Não autenticado');
    }

    const parseResult = confirmEmailChangeSchema.safeParse(data);
    if (!parseResult.success) {
      throw validationErrorFromZod(parseResult.error);
    }

    const { email } = await EmailChangeService.confirmEmailChange(user.userId, parseResult.data.code);

    return { success: true, email };
  } catch (error) {
    return toActionError(error, 'confirmEmailChangeAction');
  }
}

export async function completeProfileAction(data: { cpf: string; phone: string; address: { cep: string; street: string; number: string; complement?: string; neighborhood: string; city: string; state: string }; agreeToTerms: boolean }) {
  try {
    const user = await getUserAction();
    if (!user || !user.userId) {
      throw new AuthenticationError('Não autenticado');
    }

    // Same schema as the /completar-perfil form, so a direct call can't store
    // data the form would refuse (complete-profile-page-redesign D2), and
    // nothing is saved without the terms acceptance (auth-terms-and-entry-fixes).
    const parsed = completeProfileSchema.safeParse({ cpf: data?.cpf, phone: data?.phone, ...data?.address, agreeToTerms: data?.agreeToTerms });
    if (!parsed.success) {
      throw validationErrorFromZod(parsed.error);
    }
    const details = parsed.data;

    // Before any write: a CEP rejection must not leave cpf/phone saved
    // without an address (address-cep-autofill D3).
    await AddressService.assertMatchesCep({ cep: details.cep, city: details.city, state: details.state });

    await ProfileService.completeProfile(user.userId, details);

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
    return toActionError(error, 'completeProfileAction');
  }
}
