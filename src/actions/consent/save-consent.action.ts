'use server';

import { ConsentService } from '@/services/consent/consent.service';
import { getUserAction } from '@/actions/authActions';
import { headers } from 'next/headers';
import { getClientIp } from '@/lib/getClientIp';
import { toActionError } from '@/lib/actionError';

export async function saveConsentAction(categories: unknown) {
  const user = await getUserAction();
  
  if (!user || !user.userId) {
    return { success: false, error: 'Usuário não autenticado' };
  }

  const h = await headers();
  const ipAddress = getClientIp({ headers: h });
  const userAgent = h.get('user-agent') || undefined;

  try {
    const result = await ConsentService.updateConsent(
      user.userId,
      categories,
      { ipAddress, userAgent }
    );

    if (!result.ok) {
      return { success: false, ...toActionError(result.error, 'saveConsentAction') };
    }
  } catch (error) {
    return { success: false, ...toActionError(error, 'saveConsentAction') };
  }

  return { success: true };
}
