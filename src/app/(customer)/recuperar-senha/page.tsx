"use client";

import React from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { RecoveryFlow } from '@/features/auth/components/RecoveryFlow';

export default function RecuperarSenhaPage() {
  return (
    <>
      <PublicHeader />
      <AuthLayout>
        <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
          <RecoveryFlow />
        </div>
      </AuthLayout>
    </>
  );
}
