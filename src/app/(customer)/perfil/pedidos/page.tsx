import { Suspense } from 'react';
import { ProfileOrdersPage } from '@/features/profile/pages/ProfileOrdersPage';
import { ProfileOrdersSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

export default function Page() {
  return (
    // The list's page and page size live in the URL's query.
    <Suspense fallback={<ProfileOrdersSkeleton />}>
      <ProfileOrdersPage />
    </Suspense>
  );
}
