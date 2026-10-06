"use client";

import React, { useState } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { CartItemList } from '../components/CartItemList';
import { ShippingCalculator } from '../components/ShippingCalculator';
import { ShippingOptions } from '../components/ShippingOptions';
import { OrderSummary } from '../components/OrderSummary';
import { PixModal } from '../components/PixModal';
import { AddressSelector } from '../components/AddressSelector';
import { useCartReservations } from '../hooks/useCartReservations';
import { useOrderQuote } from '../hooks/useOrderQuote';
import { useCartStore } from '@/store/useCartStore';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useRouter } from 'next/navigation';

export function CartPage() {
  const { items, setIsCheckoutFlow, clearCart } = useCartStore();
  const { isAuthenticated } = useAuth();
  const { status, ttlSeconds, reserveAgain } = useCartReservations();
  const quote = useOrderQuote(isAuthenticated);
  const router = useRouter();
  const [pixOrderId, setPixOrderId] = useState<string | null>(null);

  // "Reservar novamente?" opens each time the cart becomes unreserved (the
  // hold ran out, or the cart arrived without one). "Agora não" keeps it
  // closed until the next time that happens. Tracking the previous status
  // during render resets the dismissal without an effect.
  const [expiryDismissed, setExpiryDismissed] = useState(false);
  const [lastStatus, setLastStatus] = useState(status);
  if (status !== lastStatus) {
    setLastStatus(status);
    if (status !== 'unreserved') setExpiryDismissed(false);
  }
  // Placing an order releases the cart's holds while the items stay in the
  // cart until payment, so never ask while a Pix payment is open.
  const isExpiryDialogOpen = status === 'unreserved' && !expiryDismissed && pixOrderId === null && items.length > 0;
  const ttlMinutes = Math.max(1, Math.round(ttlSeconds / 60));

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
    router.push(`/perfil/pedidos/${orderId}`);
  };

  // "Fechar e pagar depois" (or Escape): straight to the order page, which
  // shows the same Pix code inline and states its deadline.
  const handlePayLater = () => {
    const orderId = pixOrderId;
    setPixOrderId(null);
    if (orderId) router.push(`/perfil/pedidos/${orderId}`);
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

      <FeedbackModal
        isOpen={isExpiryDialogOpen}
        onClose={() => setExpiryDismissed(true)}
        onCancel={() => setExpiryDismissed(true)}
        cancelText="Agora não"
        // No dismissal flag here: once the cart is reserved the dialog closes
        // because the status changed, and the next lapse must ask again.
        onConfirm={() => reserveAgain()}
        confirmText="Reservar novamente"
        title="Reservar novamente?"
        message={`Como trabalhamos com lotes de quantidade limitada, seus itens ficam reservados por ${ttlMinutes} minutos e voltam ao estoque quando o tempo acaba.`}
        type="info"
      />

      <PixModal
        orderId={pixOrderId}
        mode="new"
        onClose={handlePayLater}
        onNewOrder={() => setPixOrderId(null)}
        onConfirmed={handlePaymentConfirmed}
      />
    </main>
  );
}
