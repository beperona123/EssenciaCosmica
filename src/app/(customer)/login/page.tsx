"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { LoginForm } from '@/features/auth/components/LoginForm';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { GoogleSignInButton } from '@/features/auth/components/GoogleSignInButton';
import { AuthOutcomeNotice } from '@/features/auth/components/AuthOutcomeNotice';

export default function LoginPage() {
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  // The proxy already sends a signed-in visitor home; this covers a session
  // that only resolves after render (google-login-session-handoff D2).
  React.useEffect(() => {
    if (isAuthenticated) router.replace('/');
  }, [isAuthenticated, router]);

  const handleSuccess = () => {
    router.push('/');
  };

  return (
    <>
      <PublicHeader />
      <AuthLayout>
        <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
          <Typography variant="h1" color="dark-bg" as="h1" className="text-center mb-4 lg:mb-12">
            Entrar
          </Typography>

          <GoogleSignInButton />

          <div className="flex items-center w-full gap-4 py-2">
            <div className="flex-1 h-px bg-white" />
            <Typography variant="body" color="dark-bg" className="text-xs uppercase tracking-widest">ou</Typography>
            <div className="flex-1 h-px bg-white" />
          </div>

          <LoginForm onSuccess={handleSuccess} />
        </div>
      </AuthLayout>
      <AuthOutcomeNotice />
    </>
  );
}
