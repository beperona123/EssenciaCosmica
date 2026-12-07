import { Suspense } from 'react';
import { Metadata } from 'next';
import { ProfileShell } from '@/features/profile/pages/ProfileShell';
import { ProfileShellSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

export const metadata: Metadata = {
  title: 'Meu Perfil | Essência Cósmica',
  description: 'Gerencie seus dados pessoais, pedidos, endereços e segurança.',
};

/** Every `/perfil/*` section renders inside the same shell (profile-routes-and-order-payment D1). */
export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return (
    // The shell reads the URL's query (for returnTo), which needs a Suspense boundary.
    <Suspense fallback={<ProfileShellSkeleton />}>
      <ProfileShell>{children}</ProfileShell>
    </Suspense>
  );
}
