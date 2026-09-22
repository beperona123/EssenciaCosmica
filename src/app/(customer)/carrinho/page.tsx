import { CartPage } from '@/features/checkout/pages/CartPage';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Meu Carrinho | Essência Cósmica',
  description: 'Finalize suas compras.',
};

export default function Page() {
  return <CartPage />;
}
