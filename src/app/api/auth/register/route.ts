import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/authService';

export async function POST(req: NextRequest) {
  try {
    const data = await req.json();
    const { accessToken, refreshToken } = await AuthService.register(data);
    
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
    
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error: any) {
    if (error.message === 'OAUTH_CONFLICT') {
      return NextResponse.json(
        { error: 'Você já possui uma conta registrada fora dos serviços Google.', code: 'OAUTH_CONFLICT' },
        { status: 409 }
      );
    }
    if (error.message === 'REGISTRATION_NOT_AUTHORIZED') {
      return NextResponse.json(
        { error: 'Sessão de registro expirada. Verifique o OTP novamente.', code: 'REGISTRATION_NOT_AUTHORIZED' },
        { status: 403 }
      );
    }
    return NextResponse.json({ error: 'Erro ao registrar.', code: 'UNKNOWN_ERROR' }, { status: 500 });
  }
}
