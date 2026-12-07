import { Suspense } from 'react';
import { Metadata } from 'next';
import { ProfileOrderPage } from '@/features/profile/pages/ProfileOrderPage';
import { ProfileOrderDetailSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

export const metadata: Metadata = {
  title: 'Meu Pedido | Essência Cósmica',
  description: 'Acompanhe o status e o pagamento do seu pedido.',
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    // The back arrow reads the list's page from the URL's query.
    <Suspense fallback={<ProfileOrderDetailSkeleton />}>
      <ProfileOrderPage key={id} orderId={id} />
    </Suspense>
  );
}
