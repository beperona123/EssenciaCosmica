import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export const POST = apiHandler(async (req: NextRequest) => {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (!refreshToken) {
    throw new AuthenticationError('Refresh token não fornecido');
  }

  const ip = getClientIp(req);
  
  try {
    const { accessToken, refreshToken: newRefreshToken } = await AuthService.refreshSession(refreshToken, ip);

    cookieStore.set('accessToken', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 15 * 60 // 15 mins
    });

    cookieStore.set('refreshToken', newRefreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 // 7 days
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    if (error instanceof AuthorizationError) {
      cookieStore.delete('accessToken');
      cookieStore.delete('refreshToken');
    }
    throw error;
  }
});
