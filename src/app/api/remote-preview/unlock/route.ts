import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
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
    // 'lax', not 'strict': a 'strict' cookie is dropped by the browser for an
    // <Image priority> preload fetch that follows a client-side route change —
    // confirmed live through a real dev:remote tunnel session, the cookie existed
    // in the browser's jar but was omitted from that specific request, bouncing the
    // image itself back through the passcode gate even with a valid session. 'lax'
    // is still sent for same-site GET subresource requests and is sufficient for a
    // single-passcode dev-only gate (no state-changing request this protects).
    sameSite: 'lax',
    maxAge: 12 * 60 * 60, // 12h, matches mintRemotePreviewToken's token expiry
  });

  return NextResponse.json({ success: true }, { status: 200 });
});
