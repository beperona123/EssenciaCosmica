import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { AuthenticationError, ValidationError } from '@/lib/errors';
import { mintRemotePreviewToken } from '@/lib/remote-preview-gate';

const unlockSchema = z.object({
  passcode: z.string().min(1, 'Senha é obrigatória'),
});

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await req.json();
  const parseResult = unlockSchema.safeParse(body);
  if (!parseResult.success) {
    const errorMessages = parseResult.error.issues.map((e) => e.message).join(', ');
    throw new ValidationError('Dados inválidos: ' + errorMessages);
  }

  const token = await mintRemotePreviewToken(parseResult.data.passcode);
  if (!token) {
    throw new AuthenticationError('Senha incorreta.');
  }

  const cookieStore = await cookies();
  cookieStore.set('remotePreview', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 12 * 60 * 60, // 12h, matches mintRemotePreviewToken's token expiry
  });

  return NextResponse.json({ success: true }, { status: 200 });
});
