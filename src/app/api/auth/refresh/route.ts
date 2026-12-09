import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { clearSessionCookies, setSessionCookies } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (!refreshToken) {
    throw new AuthenticationError('Refresh token não fornecido');
  }

  const ip = getClientIp(req);
  
  try {
    const { accessToken, refreshToken: newRefreshToken } = await AuthService.refreshSession(refreshToken, ip);

    // No refresh token on the grace path (a concurrent refresh already rotated
    // it): leave the browser's cookie as the winning refresh set it.
    setSessionCookies(cookieStore, { accessToken, refreshToken: newRefreshToken });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      clearSessionCookies(cookieStore);
    }
    throw error;
  }
});
