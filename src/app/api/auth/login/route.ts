import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { validationErrorFromZod } from '@/lib/zodValidationError';
import { loginSchema } from '@/schemas/auth.schema';
import { getClientIp } from '@/lib/getClientIp';
import { setSessionCookies } from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = loginSchema.safeParse(body);
  if (!parseResult.success) throw validationErrorFromZod(parseResult.error);
  const { email, password } = parseResult.data;

  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent');
  const { accessToken, refreshToken } = await AuthService.login(email, password, ip, { userAgent });
  
  const cookieStore = await cookies();
  setSessionCookies(cookieStore, { accessToken, refreshToken });
  
  return NextResponse.json({ success: true }, { status: 200 });
});
