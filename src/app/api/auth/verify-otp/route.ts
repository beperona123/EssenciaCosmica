import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';

export async function POST(req: NextRequest) {
  try {
    const { email, code } = await req.json();
    if (!email || !code) {
      return NextResponse.json({ error: 'Email e código são obrigatórios' }, { status: 400 });
    }

    const isValid = await AuthService.verifyOTP(email, code);
    if (!isValid) {
      return NextResponse.json({ error: 'Código inválido.', code: 'INVALID_CODE' }, { status: 401 });
    }
    
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    if (error.message === 'OTP_EXPIRED') {
      return NextResponse.json(
        { error: 'Código expirado, por favor gere um novo.', code: 'OTP_EXPIRED' },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: 'Falha ao verificar código.', code: 'UNKNOWN_ERROR' },
      { status: 500 }
    );
  }
}
