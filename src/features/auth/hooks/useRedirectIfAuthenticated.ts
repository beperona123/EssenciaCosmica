"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { loginReturnTo } from '../lib/loginReturnTo';

// Complementa o proxy (GUEST_ONLY_ROUTES) para sessões que só resolvem após o render inicial (ex.: retorno OAuth)
export function useRedirectIfAuthenticated(): void {
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (isAuthenticated) router.replace(loginReturnTo());
  }, [isAuthenticated, router]);
}
