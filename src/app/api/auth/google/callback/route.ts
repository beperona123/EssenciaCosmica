import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const code = searchParams.get('code');

  if (!code) {
    return NextResponse.redirect(new URL('/login?error=NO_CODE', req.url));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/auth/google/callback`;

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId!,
        client_secret: clientSecret!,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok) {
      console.error('Google Token Error:', tokenData);
      return NextResponse.redirect(new URL('/login?error=GOOGLE_AUTH_FAILED', req.url));
    }

    const userResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    const userData = await userResponse.json();

    if (!userResponse.ok || !userData.email) {
      return NextResponse.redirect(new URL('/login?error=GOOGLE_USER_FETCH_FAILED', req.url));
    }

    const { accessToken, refreshToken, isNewUser } = await AuthService.googleLoginOrRegister(
      userData.email,
      userData.name || 'User'
    );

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

    if (isNewUser) {
      return NextResponse.redirect(new URL('/?google_registered=true', req.url));
    } else {
      return NextResponse.redirect(new URL('/?google_logged_in=true', req.url));
    }

  } catch (error: any) {
    console.error('Google OAuth Error:', error);
    if (error.code === 'OAUTH_CONFLICT') {
      return NextResponse.redirect(new URL('/login?error=OAUTH_CONFLICT', req.url));
    }
    return NextResponse.redirect(new URL('/login?error=INTERNAL_ERROR', req.url));
  }
}
