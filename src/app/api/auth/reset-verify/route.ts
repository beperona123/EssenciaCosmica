import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const { email, code } = await req.json();
  if (!email || !code) {
    throw new ValidationError('Email e código são obrigatórios');
  }

  const result = await AuthService.verifyPasswordResetOTP(email, code);
  
  if (!result.valid) {
    return NextResponse.json({ error: 'Código inválido ou expirado' }, { status: 401 });
  }

  return NextResponse.json({ success: true, resetToken: result.resetToken }, { status: 200 });
});
