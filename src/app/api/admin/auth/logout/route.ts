import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { ADMIN_ACCESS_TOKEN_COOKIE, ADMIN_REFRESH_TOKEN_COOKIE } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const ip = getClientIp(req);
  if (!isAllowedAdminIp(ip)) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = cookieStore.get(ADMIN_REFRESH_TOKEN_COOKIE)?.value;

  try {
    if (token || refreshToken) {
      await AuthService.logout(token, refreshToken);
    }
  } finally {
    cookieStore.delete(ADMIN_ACCESS_TOKEN_COOKIE);
    cookieStore.delete(ADMIN_REFRESH_TOKEN_COOKIE);
  }

  return NextResponse.json({ success: true }, { status: 200 });
});
