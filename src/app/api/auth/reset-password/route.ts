import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';
import { ValidationError } from '@/lib/errors';
import { passwordSchema } from '@/schemas/auth.schema';

export const POST = apiHandler(async (req: NextRequest) => {
  const data = await req.json();
  const authHeader = req.headers.get('Authorization');
  const resetToken = authHeader?.replace('Bearer ', '') || data.resetToken;

  if (!resetToken) {
    throw new ValidationError('Token de reset é obrigatório');
  }
  const parseResult = passwordSchema.safeParse(data);
  if (!parseResult.success) {
    const errorMessages = parseResult.error.issues.map((e: any) => e.message).join(', ');
    throw new ValidationError('Senha inválida: ' + errorMessages);
  }
  const { password } = parseResult.data;

  await AuthService.resetPassword(password, resetToken);
  
  return NextResponse.json({ success: true }, { status: 200 });
});
