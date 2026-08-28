import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';

export const POST = apiHandler(async (req: NextRequest) => {
  const { email, password } = await req.json();
  if (!email || !password) {
    throw new ValidationError('Email e nova senha são obrigatórios');
  }

  await AuthService.resetPassword(email, password);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
