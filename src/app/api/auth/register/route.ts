import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { AuthorizationError, ValidationError } from '@/lib/errors';
import { backendRegisterSchema } from '@/schemas/auth.schema';
import { ACCESS_TOKEN_MAX_AGE, REFRESH_TOKEN_MAX_AGE, sessionCookieOptions } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = backendRegisterSchema.safeParse(body);
  if (!parseResult.success) {
    const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
    throw new ValidationError('Dados de registro inválidos: ' + errorMessages);
  }
  const data = parseResult.data;

  const authHeader = req.headers.get('Authorization');
  const registerToken = authHeader?.replace('Bearer ', '') || data.registerToken;

  if (!registerToken) {
    throw new AuthorizationError('Token de registro não fornecido.');
  }

  const { accessToken, refreshToken } = await AuthService.register(data, registerToken);
  
  const cookieStore = await cookies();
  cookieStore.set('accessToken', accessToken, sessionCookieOptions(ACCESS_TOKEN_MAX_AGE));
  
  cookieStore.set('refreshToken', refreshToken, sessionCookieOptions(REFRESH_TOKEN_MAX_AGE));
  
  return NextResponse.json({ success: true }, { status: 201 });
});
