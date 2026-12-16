"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { PersonalInfoSection } from '../components/PersonalInfoSection';
import { SecuritySection } from '../components/SecuritySection';
import { PROFILE_PATHS } from '../components/ProfileSidebar';

export function ProfileDataPage() {
  const { user } = useAuth();
  return <PersonalInfoSection authProvider={user?.authProvider} />;
}

// Contas Google não têm senha local e são redirecionadas para /perfil/dados
export function ProfileSecurityPage() {
  const router = useRouter();
  const { user } = useAuth();
  const isGoogle = user?.authProvider === 'GOOGLE';
  React.useEffect(() => {
    if (isGoogle) router.replace(PROFILE_PATHS.personalData);
  }, [isGoogle, router]);
  return isGoogle ? null : <SecuritySection />;
}
