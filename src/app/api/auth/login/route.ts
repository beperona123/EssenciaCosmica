import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/authService';

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ error: 'Email e senha são obrigatórios' }, { status: 400 });
    }

    const ip = getClientIp(req);
    const { accessToken, refreshToken } = await AuthService.login(email, password, ip);
    
    const cookieStore = await cookies();
    cookieStore.set('accessToken', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 15 * 60 // 15 mins
    });
    
    cookieStore.set('refreshToken', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 // 7 days
    });
    
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    if (error.message === 'TOO_MANY_REQUESTS') {
      return NextResponse.json(
        { error: 'Muitas tentativas. Conta bloqueada temporariamente.', code: 'TOO_MANY_REQUESTS' },
        { status: 429 }
      );
    }
    return NextResponse.json(
      { error: 'Credenciais inválidas.', code: 'INVALID_CREDENTIALS' },
      { status: 401 }
    );
  }
}
