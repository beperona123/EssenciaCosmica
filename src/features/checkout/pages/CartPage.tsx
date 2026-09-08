"use client";

import React, { useState } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Footer } from '@/reusable/layout/Footer';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CartItemList } from '../components/CartItemList';
import { CheckoutReservationBar } from '../components/CheckoutReservationBar';
import { ShippingCalculator } from '../components/ShippingCalculator';
import { OrderSummary } from '../components/OrderSummary';
import { PixModal } from '../components/PixModal';
import { AddressSelector } from '../components/AddressSelector';
import { useCartStore } from '@/store/useCartStore';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useRouter } from 'next/navigation';

export function CartPage() {
  const { items, setIsCheckoutFlow, clearCart } = useCartStore();
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const [pixOrderId, setPixOrderId] = useState<string | null>(null);

  const isEmpty = items.length === 0;

  const handleNotAuthenticated = () => {
    setIsCheckoutFlow(true);
    router.push('/cadastro');
  };

  const handleOrderPlaced = (orderId: string) => {
    setPixOrderId(orderId);
  };

  const handlePaymentConfirmed = (orderId: string) => {
    clearCart();
    router.push(`/pedido/${orderId}`);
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
          <div className="w-full px-page-margin border-t border-outline  py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 flex flex-col gap-8">
              <CheckoutReservationBar />
              <CartItemList />

              <div className="w-full">
                {isAuthenticated ? (
                  <div className="flex flex-col gap-4">
                    <Typography variant="h2" color="light-bg">Endereço de Entrega</Typography>
                    <AddressSelector />
                  </div>
                ) : (
                  <ShippingCalculator />
                )}
              </div>
            </div>

            <div className="lg:col-span-1 h-full">
              <OrderSummary
                onFinish={handleNotAuthenticated}
                onOrderPlaced={handleOrderPlaced}
                isAuthenticated={isAuthenticated}
              />
            </div>
          </div>
        )}
      </div>
      <PixModal orderId={pixOrderId} onClose={() => setPixOrderId(null)} onConfirmed={handlePaymentConfirmed} />
      <Footer />
    </main>
  );
}
