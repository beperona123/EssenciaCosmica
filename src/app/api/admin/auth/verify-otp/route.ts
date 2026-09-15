import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { z } from 'zod';
import { AuthorizationError, ValidationError } from '@/lib/errors';
import { getClientIp } from '@/lib/get-client-ip';
import { isAllowedAdminIp } from '@/lib/admin-ip-allowlist';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  code: z.string().min(6).max(6),
});

export const POST = apiHandler(async (req: NextRequest) => {
  const ip = getClientIp(req);
  if (!isAllowedAdminIp(ip)) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const body = await req.json();
  const parseResult = schema.safeParse(body);

  if (!parseResult.success) {
    throw new ValidationError('Dados inválidos');
  }

  const { email, password, code } = parseResult.data;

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
