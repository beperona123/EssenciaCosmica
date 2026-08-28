import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { AuthorizationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const data = await req.json();
  const authHeader = req.headers.get('Authorization');
  const registerToken = authHeader?.replace('Bearer ', '') || data.registerToken;

  if (!registerToken) {
    throw new AuthorizationError('Token de registro não fornecido.');
  }

  const { accessToken, refreshToken } = await AuthService.register(data, registerToken);
  
  const cookieStore = await cookies();
  cookieStore.set('accessToken', accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 15 * 60 // 15 mins
  });
  
  cookieStore.set('refreshToken', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 // 7 days
  });
  
  return NextResponse.json({ success: true }, { status: 201 });
});
