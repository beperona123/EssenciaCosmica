"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { PersonalInfoSection } from '../components/PersonalInfoSection';
import { SecuritySection } from '../components/SecuritySection';
import { PROFILE_PATHS } from '../components/ProfileSidebar';

/** `/perfil/dados`. */
export function ProfileDataPage() {
  const { user } = useAuth();
  return <PersonalInfoSection authProvider={user?.authProvider} />;
}

/**
 * `/perfil/seguranca`: the password change, for password accounts. A Google
 * account has no password here, so it is sent to its data instead (profile
 * "Each profile section has its own URL").
 */
export function ProfileSecurityPage() {
  const router = useRouter();
  const { user } = useAuth();
  const isGoogle = user?.authProvider === 'GOOGLE';
  React.useEffect(() => {
    if (isGoogle) router.replace(PROFILE_PATHS.personalData);
  }, [isGoogle, router]);
  return isGoogle ? null : <SecuritySection />;
}
