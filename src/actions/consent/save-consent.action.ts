'use server';

import { ConsentService } from '@/services/consent/consent.service';
import { getUserAction } from '@/actions/authActions';
import { headers } from 'next/headers';
import { getClientIp } from '@/lib/getClientIp';

export async function saveConsentAction(categories: unknown) {
  const user = await getUserAction();
  
  if (!user || !user.userId) {
    return { success: false, error: 'Usuário não autenticado' };
  }

  const h = await headers();
  const ipAddress = getClientIp({ headers: h });
  const userAgent = h.get('user-agent') || undefined;

  const result = await ConsentService.updateConsent(
    user.userId,
    categories,
    { ipAddress, userAgent }
  );

  if (!result.ok) {
    return { success: false, error: result.error.message };
  }

  return { success: true };
}
