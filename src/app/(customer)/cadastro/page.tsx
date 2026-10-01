"use client";

import React from 'react';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { RegisterFlow } from '@/features/auth/components/RegisterFlow';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { useRouter } from 'next/navigation';

export default function RegisterPage() {
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  // The proxy already sends a signed-in visitor home; this covers a session
  // that only resolves after render (google-login-session-handoff D2).
  React.useEffect(() => {
    if (isAuthenticated) router.replace('/');
  }, [isAuthenticated, router]);

  return (
    <>
      <PublicHeader />
      <AuthLayout>
        <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
          <RegisterFlow />
        </div>
      </AuthLayout>
    </>
  );
}
