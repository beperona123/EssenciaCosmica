import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService, registrationNotAuthorizedError } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { validationErrorFromZod } from '@/lib/zodValidationError';
import { backendRegisterSchema } from '@/schemas/auth.schema';
import { setSessionCookies } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = backendRegisterSchema.safeParse(body);
  if (!parseResult.success) throw validationErrorFromZod(parseResult.error);
  const data = parseResult.data;

  const authHeader = req.headers.get('Authorization');
  const registerToken = authHeader?.replace('Bearer ', '') || data.registerToken;

  if (!registerToken) throw registrationNotAuthorizedError();

  const { accessToken, refreshToken } = await AuthService.register(data, registerToken);
  
  const cookieStore = await cookies();
  setSessionCookies(cookieStore, { accessToken, refreshToken });
  
  return NextResponse.json({ success: true }, { status: 201 });
});
