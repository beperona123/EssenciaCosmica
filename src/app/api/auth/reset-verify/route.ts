import { NextRequest, NextResponse } from 'next/server';
import { AuthService, otpInvalidError } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { validationErrorFromZod } from '@/lib/zodValidationError';
import { emailCodeSchema } from '@/schemas/auth.schema';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = emailCodeSchema.safeParse(body);
  if (!parseResult.success) {
    throw validationErrorFromZod(parseResult.error, 'Email e código são obrigatórios e devem ser válidos');
  }
  const { email, code } = parseResult.data;

  const result = await AuthService.verifyPasswordResetOTP(email, code);
  if (!result.valid) throw otpInvalidError();

  return NextResponse.json({ success: true, resetToken: result.resetToken }, { status: 200 });
});
