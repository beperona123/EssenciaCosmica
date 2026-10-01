"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/providers/AuthProvider';

/**
 * Guest-only pages (`/login`, `/cadastro`) send a signed-in visitor home. The
 * proxy does this before render (`GUEST_ONLY_ROUTES` in `src/proxy.ts`); this
 * covers a session that only resolves after render (google-login-session-handoff D2).
 */
export function useRedirectIfAuthenticated(): void {
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (isAuthenticated) router.replace('/');
  }, [isAuthenticated, router]);
}
