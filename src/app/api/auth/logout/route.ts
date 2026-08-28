import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/api-handler';

export const POST = apiHandler(async (req: NextRequest) => {
  const cookieStore = await cookies();
  const token = cookieStore.get('accessToken')?.value;
  
  if (token) {
    await AuthService.logout(token);
  }
  
  cookieStore.delete('accessToken');
  cookieStore.delete('refreshToken');
  
  return NextResponse.json({ success: true }, { status: 200 });
});
