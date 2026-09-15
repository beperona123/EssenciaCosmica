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
});

export const POST = apiHandler(async (req: NextRequest) => {
  const ip = getClientIp(req);
  if (!isAllowedAdminIp(ip)) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const body = await req.json();
  const parseResult = schema.safeParse(body);

  if (!parseResult.success) {
    throw new ValidationError('Email ou senha inválidos');
  }

  const { email, password } = parseResult.data;

  await AuthService.requestAdminMFA(email, password, ip);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
