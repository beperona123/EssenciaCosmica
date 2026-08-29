import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';
import { emailCodeSchema } from '@/schemas/auth.schema';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = emailCodeSchema.safeParse(body);
  if (!parseResult.success) {
    throw new ValidationError('Email e código são obrigatórios e devem ser válidos');
  }
  const { email, code } = parseResult.data;

  const result = await AuthService.verifyPasswordResetOTP(email, code);
  
  if (!result.valid) {
    return NextResponse.json({ error: 'Código inválido ou expirado' }, { status: 401 });
  }

  return NextResponse.json({ success: true, resetToken: result.resetToken }, { status: 200 });
});
