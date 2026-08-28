import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export const POST = apiHandler(async (req: NextRequest) => {
  const { email } = await req.json();
  if (!email) {
    throw new ValidationError('Email obrigatório');
  }

  const ip = getClientIp(req);
  await AuthService.requestPasswordReset(email, ip);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
