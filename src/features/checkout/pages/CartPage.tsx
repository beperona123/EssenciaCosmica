"use client";

import React, { useState } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Footer } from '@/reusable/layout/Footer';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CartItemList } from '../components/CartItemList';
import { ShippingCalculator } from '../components/ShippingCalculator';
import { OrderSummary } from '../components/OrderSummary';
import { PixModal } from '../components/PixModal';
import { useCartStore } from '@/store/useCartStore';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useRouter } from 'next/navigation';

export function CartPage() {
  const { items, setIsCheckoutFlow } = useCartStore();
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const [isPixModalOpen, setIsPixModalOpen] = useState(false);

  const isEmpty = items.length === 0;

  const handleFinish = () => {
    if (!isAuthenticated) {
      setIsCheckoutFlow(true);
      router.push('/cadastro');
    } else {
      setIsPixModalOpen(true);
    }
  };

  return (
    <main className="min-h-screen relative">
      <PublicHeader />

      <div className="w-full pt-[20vh] pb-3 lg:pb-12 flex flex-col items-center justify-center gap-8">
        <Typography variant="h1" color="light-bg">
          Meu Carrinho
        </Typography>
        {isEmpty ? (
          <div className="flex flex-col w-full h-full items-center justify-center py-12 gap-6 px-page-margin border-t border-outline">
            <Typography variant="h4" color="light-bg" className="font-headline">
              Você não tem nenhum produto no carrinho, confira nossa lista de produtos.
            </Typography>
            <Link href="/">
              <Button size="lg">Voltar aos produtos</Button>
            </Link>
          </div>
        ) : (
          <div className="px-page-margin border-t border-outline  py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 flex flex-col gap-8">
              <CartItemList />

              <div className=" grid grid-cols-1 md:grid-cols-2 gap-8">
                {isAuthenticated ? (
                  <div className="flex flex-col gap-4 border border-outline rounded-[var(--radius)] p-4 bg-surface">
                    <Typography variant="h4" color="light-bg" className="font-headline">Endereço de Entrega</Typography>
                    {/* Placeholder para AddressSelector que será implementado posteriormente */}
                    <div className="bg-surface-container p-4 rounded-md">
                      <Typography variant="body" color="light-bg" className="font-bold">Endereço Principal</Typography>
                      <Typography variant="label" color="light-bg">Rua Exemplo, 123</Typography>
                    </div>
                    <Button variant="outline" onClick={() => router.push('/perfil?origin=cart')}>
                      Criar novo endereço
                    </Button>
                  </div>
                ) : (
                  <ShippingCalculator />
                )}
              </div>
            </div>

            <div className="lg:col-span-1 h-fit sticky top-32">
              <OrderSummary onFinish={handleFinish} isAuthenticated={isAuthenticated} />
            </div>
          </div>
        )}
      </div>
      <PixModal isOpen={isPixModalOpen} onClose={() => setIsPixModalOpen(false)} />
    </main>
  );
}
