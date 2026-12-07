"use client";

import React from 'react';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { RegisterFlow } from '@/features/auth/components/RegisterFlow';
import { useRedirectIfAuthenticated } from '@/features/auth/hooks/useRedirectIfAuthenticated';

export default function RegisterPage() {
  useRedirectIfAuthenticated();

  return (
    <AuthLayout>
      <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
        <RegisterFlow />
      </div>
    </AuthLayout>
  );
}
