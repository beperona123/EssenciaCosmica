import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError, AuthenticationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const { email, code } = await req.json();
  if (!email || !code) {
    throw new ValidationError('Email e código são obrigatórios');
  }

  const isValid = await AuthService.verifyOTP(email, code);
  if (!isValid) {
    throw new AuthenticationError('Código inválido.');
  }
  
  return NextResponse.json({ success: true }, { status: 200 });
});
