import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { clearSessionCookies } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async () => {
  const cookieStore = await cookies();
  const token = cookieStore.get('accessToken')?.value;
  const refreshToken = cookieStore.get('refreshToken')?.value;

  // Revoga a sessão de refresh mesmo com access token expirado; limpa cookies no finally mesmo se a revogação falhar
  try {
    if (token || refreshToken) {
      await AuthService.logout(token, refreshToken);
    }
  } finally {
    clearSessionCookies(cookieStore);
  }

  return NextResponse.json({ success: true }, { status: 200 });
});
