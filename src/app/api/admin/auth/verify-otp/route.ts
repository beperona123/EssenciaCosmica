import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { z } from 'zod';
import { ValidationError } from '@/lib/errors';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  code: z.string().min(6).max(6),
});

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = schema.safeParse(body);
  
  if (!parseResult.success) {
    throw new ValidationError('Dados inválidos');
  }
  
  const { email, password, code } = parseResult.data;
  const ip = getClientIp(req);
  
  const { accessToken, refreshToken } = await AuthService.verifyAdminMFA(email, password, code, ip);
  
  const response = NextResponse.json({ success: true }, { status: 200 });
  
  response.cookies.set('accessToken', accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 15 * 60 // 15 mins
  });

  response.cookies.set('refreshToken', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 // 7 days
  });
  
  return response;
});
