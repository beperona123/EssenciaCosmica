import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { ValidationError } from '@/lib/errors';
import { loginSchema } from '@/schemas/auth.schema';
import { getClientIp } from '@/lib/getClientIp';
import { ACCESS_TOKEN_MAX_AGE, REFRESH_TOKEN_MAX_AGE, sessionCookieOptions } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = loginSchema.safeParse(body);
  if (!parseResult.success) {
    const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
    throw new ValidationError('Dados de login inválidos: ' + errorMessages);
  }
  const { email, password } = parseResult.data;

  const ip = getClientIp(req);
  const { accessToken, refreshToken } = await AuthService.login(email, password, ip);
  
  const cookieStore = await cookies();
  cookieStore.set('accessToken', accessToken, sessionCookieOptions(ACCESS_TOKEN_MAX_AGE));
  
  cookieStore.set('refreshToken', refreshToken, sessionCookieOptions(REFRESH_TOKEN_MAX_AGE));
  
  return NextResponse.json({ success: true }, { status: 200 });
});
