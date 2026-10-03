import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';

export const POST = apiHandler(async () => {
  const cookieStore = await cookies();
  const token = cookieStore.get('accessToken')?.value;
  const refreshToken = cookieStore.get('refreshToken')?.value;

  // Revokes the refresh session too, even when the access token already expired.
  if (token || refreshToken) {
    await AuthService.logout(token, refreshToken);
  }

  cookieStore.delete('accessToken');
  cookieStore.delete('refreshToken');
  
  return NextResponse.json({ success: true }, { status: 200 });
});
