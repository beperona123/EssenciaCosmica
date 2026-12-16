import { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthenticationError } from '@/lib/errors';

export interface AuthenticatedUser {
  readonly userId: string;
  readonly role: string;
}

export async function requireAuth(req: NextRequest): Promise<AuthenticatedUser> {
  const token = req.cookies.get('accessToken')?.value;
  if (!token) {
    throw new AuthenticationError('Autenticação necessária.', 'TOKEN_EXPIRED');
  }

  const payload = await verifyAccessToken(token, { audience: 'storefront' });
  if (!payload) {
    throw new AuthenticationError('Autenticação necessária.', 'TOKEN_EXPIRED');
  }

  return { userId: payload.userId, role: payload.role };
}
