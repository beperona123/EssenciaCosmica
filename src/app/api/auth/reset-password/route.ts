import { NextRequest, NextResponse } from 'next/server';
import { AuthService, resetNotAuthorizedError } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { validationErrorFromZod } from '@/lib/zodValidationError';
import { passwordSchema } from '@/schemas/auth.schema';

export const POST = apiHandler(async (req: NextRequest) => {
  const data = await req.json();
  const authHeader = req.headers.get('Authorization');
  const resetToken = authHeader?.replace('Bearer ', '') || data.resetToken;

  if (!resetToken) throw resetNotAuthorizedError();
  const parseResult = passwordSchema.safeParse(data);
  if (!parseResult.success) throw validationErrorFromZod(parseResult.error);
  const { password } = parseResult.data;

  await AuthService.resetPassword(password, resetToken);

  return NextResponse.json({ success: true }, { status: 200 });
});
