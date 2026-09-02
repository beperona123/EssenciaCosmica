import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { z } from 'zod';
import { ValidationError } from '@/lib/errors';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = schema.safeParse(body);
  
  if (!parseResult.success) {
    throw new ValidationError('Email ou senha inválidos');
  }
  
  const { email, password } = parseResult.data;
  const ip = getClientIp(req);
  
  await AuthService.requestAdminMFA(email, password, ip);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
