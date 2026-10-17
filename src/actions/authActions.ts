'use server';

import { cookies } from 'next/headers';
import { verifyAccessToken } from '@/lib/auth/jwt';

export async function getUserAction() {
  const token = (await cookies()).get('accessToken')?.value;
  if (!token) return null;
  
  const payload = await verifyAccessToken(token, { audience: 'storefront' });
  if (!payload) return null;

  return payload; // contains { userId, role }
}

