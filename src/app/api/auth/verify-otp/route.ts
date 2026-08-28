import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError, AuthenticationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const { email, code } = await req.json();
  if (!email || !code) {
    throw new ValidationError('Email e código são obrigatórios');
  }

  const result = await AuthService.verifyOTP(email, code);
  if (!result.valid) {
    throw new AuthenticationError('Código inválido.');
  }
  
  return NextResponse.json({ success: true, registerToken: result.registerToken }, { status: 200 });
});
