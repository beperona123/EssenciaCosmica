"use client";

import React, { useState } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CartItemList } from '../components/CartItemList';
import { ShippingCalculator } from '../components/ShippingCalculator';
import { ShippingOptions } from '../components/ShippingOptions';
import { OrderSummary } from '../components/OrderSummary';
import { PixModal } from '../components/PixModal';
import { AddressSelector } from '../components/AddressSelector';
import { useCartReservations } from '../hooks/useCartReservations';
import { useOrderQuote } from '../hooks/useOrderQuote';
import { useCartStore, type PendingOrder } from '@/store/useCartStore';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useOptionalTransition, useTransitionReady } from '@/reusable/providers/TransitionProvider';
import { useRouter } from 'next/navigation';

export function CartPage() {
  const { items, setIsCheckoutFlow, setPendingOrder, clearPendingOrder, resolvePendingOrder } = useCartStore();
  const { isAuthenticated } = useAuth();
  const { status: reservationStatus, refresh } = useCartReservations();
  const quote = useOrderQuote(isAuthenticated);
  const router = useRouter();
  const transition = useOptionalTransition();
  const [pixOrderId, setPixOrderId] = useState<string | null>(null);
  const [isClosingPix, setIsClosingPix] = useState(false);

  useTransitionReady(reservationStatus !== 'loading');

  // Hide the Pix modal once the curtain overlay rises so `FeedbackModal` (z-[100])
  // yields to the overlay instead of floating above it.
  const visiblePixOrderId = isClosingPix && transition?.showOverlay ? null : pixOrderId;

  const navigateTo = (href: string) =>
    transition ? transition.navigate(href) : Promise.resolve(router.push(href));

  const isEmpty = items.length === 0;

  const handleNotAuthenticated = () => {
    setIsCheckoutFlow(true);
    void navigateTo('/cadastro');
  };

  // The order released the cart's holds; its items stay in the cart, owned by
  // the order until it is paid or cancelled, so no expiry dialog asks about them.
  const handleOrderPlaced = (orderId: string, lines: PendingOrder['lines']) => {
    setPendingOrder(orderId, lines);
    setPixOrderId(orderId);
    void refresh();
  };

  // "Fazer novo pedido" on an expired charge: the order was cancelled at its
  // deadline and the cart is the buyer's again.
  const handleNewOrder = () => {
    clearPendingOrder();
    setPixOrderId(null);
  };

  const handlePaymentConfirmed = (orderId: string) => {
    // Removes the ordered lines; anything added meanwhile in another tab stays.
    resolvePendingOrder(orderId, 'PAYMENT_APPROVED');
    void navigateTo(`/perfil/pedidos/${orderId}`);
  };

  // "Fechar e pagar depois" (or Escape): keep feedback until the order page is
  // ready or the transition overlay takes over.
  const handlePayLater = async () => {
    const orderId = pixOrderId;
    if (!orderId || isClosingPix) return;
    setIsClosingPix(true);
    try {
      await navigateTo(`/perfil/pedidos/${orderId}`);
      setPixOrderId(null);
    } finally {
      setIsClosingPix(false);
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
          <div className="w-full px-page-margin border-t border-outline  py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 flex flex-col gap-8">
              <CartItemList />

              <div className="w-full">
                {isAuthenticated ? (
                  <div className="flex flex-col gap-8">
                    <div className="flex flex-col gap-4">
                      <Typography variant="h2" color="light-bg">Endereço de Entrega</Typography>
                      <AddressSelector />
                    </div>
                    <ShippingOptions quote={quote} />
                  </div>
                ) : (
                  <ShippingCalculator />
                )}
              </div>
            </div>

            <div className="lg:col-span-1 self-start lg:sticky lg:top-32">
              <OrderSummary
                quote={quote}
                onFinish={handleNotAuthenticated}
                onOrderPlaced={handleOrderPlaced}
                isAuthenticated={isAuthenticated}
              />
            </div>
          </div>
        )}
      </div>

      <PixModal
        orderId={visiblePixOrderId}
        mode="new"
        isClosing={isClosingPix}
        onClose={handlePayLater}
        onNewOrder={handleNewOrder}
        onConfirmed={handlePaymentConfirmed}
      />
    </main>
  );
}
