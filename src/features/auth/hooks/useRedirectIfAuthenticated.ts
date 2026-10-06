"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { loginReturnTo } from '../lib/loginReturnTo';

/**
 * Guest-only pages (`/login`, `/cadastro`) send a signed-in visitor on, to
 * their safe `returnTo` or home (auth "Login returns to the page that required it"). The
 * proxy does this before render (`GUEST_ONLY_ROUTES` in `src/proxy.ts`); this
 * covers a session that only resolves after render (google-login-session-handoff D2).
 */
export function useRedirectIfAuthenticated(): void {
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (isAuthenticated) router.replace(loginReturnTo());
  }, [isAuthenticated, router]);
}
