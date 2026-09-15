import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';
import { emailSchema } from '@/schemas/auth.schema';
import { getClientIp } from '@/lib/get-client-ip';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = emailSchema.safeParse(body);
  if (!parseResult.success) {
    throw new ValidationError('Email inválido');
  }
  const { email } = parseResult.data;

  const ip = getClientIp(req);
  await AuthService.requestPasswordReset(email, ip);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
