import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';

function getClientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for') || '127.0.0.1';
}

export async function POST(req: NextRequest) {
  try {
    const { email } = await req.json();
    if (!email) {
      return NextResponse.json({ error: 'Email obrigatório' }, { status: 400 });
    }

    const ip = getClientIp(req);
    await AuthService.requestOTP(email, ip);
    
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    if (error.message === 'TOO_MANY_REQUESTS') {
      return NextResponse.json(
        { error: 'Muitas requisições. Tente novamente mais tarde.', code: 'TOO_MANY_REQUESTS' },
        { status: 429 }
      );
    }
    return NextResponse.json(
      { error: 'Falha ao solicitar código.', code: 'UNKNOWN_ERROR' },
      { status: 500 }
    );
  }
}
