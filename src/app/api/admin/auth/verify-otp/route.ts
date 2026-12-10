import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { z } from 'zod';
import { AuthorizationError, ValidationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';

import {
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_MAX_AGE,
  adminSessionCookieOptions,
  ADMIN_ACCESS_TOKEN_COOKIE,
  ADMIN_REFRESH_TOKEN_COOKIE,
} from '@/lib/auth/sessionCookie';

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

  const userAgent = req.headers.get('user-agent');
  const { accessToken, refreshToken } = await AuthService.verifyAdminMFA(email, password, code, ip, userAgent);
  
  const response = NextResponse.json({ success: true }, { status: 200 });
  
  response.cookies.set(ADMIN_ACCESS_TOKEN_COOKIE, accessToken, adminSessionCookieOptions(ACCESS_TOKEN_MAX_AGE));

  response.cookies.set(ADMIN_REFRESH_TOKEN_COOKIE, refreshToken, adminSessionCookieOptions(REFRESH_TOKEN_MAX_AGE));
  
  return response;
});
