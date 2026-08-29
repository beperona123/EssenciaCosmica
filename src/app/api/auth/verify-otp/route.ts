import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError, AuthenticationError } from '@/lib/errors';
import { emailCodeSchema } from '@/schemas/auth.schema';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = emailCodeSchema.safeParse(body);
  if (!parseResult.success) {
    throw new ValidationError('Email e código são obrigatórios e devem ser válidos');
  }
  const { email, code } = parseResult.data;

  const result = await AuthService.verifyOTP(email, code);
  if (!result.valid) {
    throw new AuthenticationError('Código inválido.');
  }
  
  return NextResponse.json({ success: true, registerToken: result.registerToken }, { status: 200 });
});
