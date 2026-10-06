import { Metadata } from 'next';
import { ProfileOrderPage } from '@/features/profile/pages/ProfileOrderPage';

export const metadata: Metadata = {
  title: 'Meu Pedido | Essência Cósmica',
  description: 'Acompanhe o status e o pagamento do seu pedido.',
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProfileOrderPage key={id} orderId={id} />;
}
