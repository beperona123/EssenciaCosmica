"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { LoginForm } from '@/features/auth/components/LoginForm';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { useOptionalTransition } from '@/reusable/providers/TransitionProvider';
import { Typography } from '@/reusable/ui/typography';
import { useRedirectIfAuthenticated } from '@/features/auth/hooks/useRedirectIfAuthenticated';
import { GoogleSignInButton } from '@/features/auth/components/GoogleSignInButton';
import { AuthOutcomeNotice } from '@/features/auth/components/AuthOutcomeNotice';
import { loginReturnTo } from '@/features/auth/lib/loginReturnTo';

export default function LoginPage() {
  const router = useRouter();
  const transition = useOptionalTransition();
  useRedirectIfAuthenticated();

  // Back to the page that asked for the login, else home.
  const [returnTo, setReturnTo] = React.useState('/');
  React.useEffect(() => {
    // Read once on mount: `window.location` isn't available during prerender.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturnTo(loginReturnTo());
  }, []);

  const handleSuccess = () => {
    const destination = loginReturnTo();
    if (transition) {
      void transition.navigate(destination);
    } else {
      router.push(destination);
    }
  };

  return (
    <>
      <PublicHeader />
      <AuthLayout>
        <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
          <Typography variant="h1" color="dark-bg" as="h1" className="text-center mb-4 lg:mb-12">
            Entrar
          </Typography>

          <GoogleSignInButton returnTo={returnTo} />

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
