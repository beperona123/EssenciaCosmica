import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { clearSessionCookies, setSessionCookies } from '@/lib/auth/sessionCookie';
import { remainingSessionMaxAgeSeconds } from '@/lib/auth/sessionConfig';

export const POST = apiHandler(async (req: NextRequest) => {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (!refreshToken) {
    throw new AuthenticationError('Refresh token não fornecido');
  }

  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent');
  
  try {
    const { accessToken, refreshToken: newRefreshToken, expiresAt } = await AuthService.refreshSession(
      refreshToken,
      'storefront',
      ip,
      userAgent,
    );

    // Na janela de graça o refresh concorrente já rotacionou o cookie; mantém o cookie vencedor no navegador
    setSessionCookies(cookieStore, {
      accessToken,
      refreshToken: newRefreshToken,
      refreshMaxAge: expiresAt ? remainingSessionMaxAgeSeconds(expiresAt) : undefined,
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      clearSessionCookies(cookieStore);
    }
    throw error;
  }
});
