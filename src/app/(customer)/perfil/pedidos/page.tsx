import { Suspense } from 'react';
import { ProfileOrdersPage } from '@/features/profile/pages/ProfileOrdersPage';

export default function Page() {
  return (
    // The list's page and page size live in the URL's query.
    <Suspense>
      <ProfileOrdersPage />
    </Suspense>
  );
}
