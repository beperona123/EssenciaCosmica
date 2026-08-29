import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';
import { loginSchema } from '@/schemas/auth.schema';

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = loginSchema.safeParse(body);
  if (!parseResult.success) {
    const errorMessages = parseResult.error.issues.map((e: any) => e.message).join(', ');
    throw new ValidationError('Dados de login inválidos: ' + errorMessages);
  }
  const { email, password } = parseResult.data;

  const ip = getClientIp(req);
  const { accessToken, refreshToken } = await AuthService.login(email, password, ip);
  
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
  
  return NextResponse.json({ success: true }, { status: 200 });
});
