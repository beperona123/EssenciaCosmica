import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const { email, code } = await req.json();
  if (!email || !code) {
    throw new ValidationError('Email e código são obrigatórios');
  }

  const verified = await AuthService.verifyPasswordResetOTP(email, code);
  
  if (!verified) {
    return NextResponse.json({ error: 'Código inválido ou expirado' }, { status: 401 });
  }

  return NextResponse.json({ success: true }, { status: 200 });
});
