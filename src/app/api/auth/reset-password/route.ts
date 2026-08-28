import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const data = await req.json();
  const authHeader = req.headers.get('Authorization');
  const resetToken = authHeader?.replace('Bearer ', '') || data.resetToken;

  if (!resetToken) {
    throw new ValidationError('Token de reset é obrigatório');
  }
  const { password } = data;
  if (!password) {
    throw new ValidationError('Nova senha é obrigatória');
  }

  await AuthService.resetPassword(password, resetToken);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
