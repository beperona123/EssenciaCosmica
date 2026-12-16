"use client";

import axios from 'axios';
import '@/lib/httpClient';
import React, { useState } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CartItemList } from '../components/CartItemList';
import { ShippingCalculator } from '../components/ShippingCalculator';
import { ShippingOptions } from '../components/ShippingOptions';
import { OrderSummary } from '../components/OrderSummary';
import { PixModal } from '../components/PixModal';
import { PendingOrderNotice } from '../components/PendingOrderNotice';
import { PendingOrderDialog } from '../components/PendingOrderDialog';
import { usePendingOrderModal } from '../hooks/usePendingOrderModal';
import { rebuyOrder } from '../lib/rebuyOrder';
import { mapApiOrder } from '@/features/profile/data/mapApiOrder';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast } from '@/lib/toast';
import { AddressSelector } from '../components/AddressSelector';
import { useCartReservations } from '../hooks/useCartReservations';
import { useOrderQuote } from '../hooks/useOrderQuote';
import { quotedUnitPrices } from '../lib/priceChanges';
import { useCartStore, type PendingOrder } from '@/store/useCartStore';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export function CartPage() {
  const { items, setIsCheckoutFlow, setPendingOrder, clearPendingOrder, resolvePendingOrder } = useCartStore();
  const { isAuthenticated } = useAuth();
  const { refresh } = useCartReservations();
  const quote = useOrderQuote(isAuthenticated);
  const router = useRouter();
  const [pixOrderId, setPixOrderId] = useState<string | null>(null);
  const [isClosingPix, setIsClosingPix] = useState(false);
  const [hasLeftForOrder, setHasLeftForOrder] = useState(false);

  // Desmonta o modal Pix ao navegar para o pedido porque cacheComponents mantém a rota em <Activity> oculta e congelaria a animação de saída
  const isPixModalMounted = !hasLeftForOrder;

  const navigateTo = (href: string) => Promise.resolve(router.push(href));

  const isEmpty = items.length === 0;

  const pendingModal = usePendingOrderModal({ isAuthenticated, hasItems: !isEmpty, navigateTo });

  const handleNotAuthenticated = () => {
    setIsCheckoutFlow(true);
    void navigateTo('/cadastro');
  };

  // Remove do carrinho apenas os itens enviados no pedido, mantendo o restante livre para nova compra
  const handleOrderPlaced = (orderId: string, lines: PendingOrder['lines']) => {
    setPendingOrder(orderId, lines);
    setHasLeftForOrder(false);
    setPixOrderId(orderId);
    void refresh();
  };

  // Recompra os itens do pedido cancelado no vencimento da cobrança Pix
  const { run: runNewOrder } = useAsyncGuard();
  const handleNewOrder = () =>
    void runNewOrder(async () => {
      const orderId = pixOrderId;
      setPixOrderId(null);
      if (!orderId) return;
      try {
        const res = await axios.get(`/api/orders/${orderId}`);
        await rebuyOrder(orderId, mapApiOrder(res.data.data).products);
      } catch {
        clearPendingOrder();
        appToast.error('Não foi possível recolocar os itens no carrinho. Abra o pedido para comprar novamente.');
      }
    });

  // Opens the order page with the Pix modal still up as pending feedback, until
  // the transition overlay takes over or the page is ready; then the modal is
  // unmounted (see `isPixModalMounted`).
  const leaveForOrder = async (orderId: string) => {
    setIsClosingPix(true);
    try {
      await navigateTo(`/perfil/pedidos/${orderId}`);
    } finally {
      setHasLeftForOrder(true);
      setPixOrderId(null);
      setIsClosingPix(false);
    }
  };

  const handlePaymentConfirmed = (orderId: string) => {
    // Removes the ordered lines; anything added meanwhile in another tab stays.
    resolvePendingOrder(orderId, 'PAYMENT_APPROVED');
    if (isClosingPix) return;
    void leaveForOrder(orderId);
  };

  // "Fechar e pagar depois" (or Escape): the same exit, once.
  const handlePayLater = () => {
    const orderId = pixOrderId;
    if (!orderId || isClosingPix) return;
    void leaveForOrder(orderId);
  };

  return (
    <main className="min-h-screen relative">
      <div className="w-full pt-[20vh] pb-3 lg:pb-12 flex flex-col items-center justify-center gap-8">
        <Typography variant="h1" color="light-bg">
          Meu Carrinho
        </Typography>
        {isEmpty ? (
          <div className="flex flex-col w-full h-full items-center justify-center py-12 gap-6 px-page-margin border-t border-outline">
            <Typography variant="h4" color="light-bg" className="font-headline">
              Você não tem nenhum produto no carrinho. Confira nossa lista de produtos.
            </Typography>
            <Link href="/">
              <Button size="lg">Voltar aos produtos</Button>
            </Link>
            <PendingOrderNotice />
          </div>
        ) : (
          <div className="w-full px-page-margin border-t border-outline  py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 flex flex-col gap-8">
              <CartItemList quotedUnitPrices={quotedUnitPrices(quote.quote?.lines)} />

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
                onPendingOrderExists={pendingModal.openFromConflict}
                isAuthenticated={isAuthenticated}
              />
            </div>
          </div>
        )}
      </div>

      <PendingOrderDialog
        order={pendingModal.order}
        isCancelling={pendingModal.isCancelling}
        onPay={pendingModal.pay}
        onCancelAndMerge={() => void pendingModal.cancelAndMerge()}
        onClose={pendingModal.close}
      />

      {isPixModalMounted && (
        <PixModal
          orderId={pixOrderId}
          mode="new"
          isClosing={isClosingPix}
          onClose={handlePayLater}
          onNewOrder={handleNewOrder}
          onConfirmed={handlePaymentConfirmed}
        />
      )}
    </main>
  );
}
