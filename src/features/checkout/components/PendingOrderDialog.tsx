"use client";

import React, { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { formatPrice } from '../lib/freight';
import { orderReference, payByLabel, type PendingOrderInfo } from '../lib/pendingOrderInfo';

interface PendingOrderDialogProps {
  /** The order awaiting payment; `null` keeps the dialog closed. */
  order: PendingOrderInfo | null;
  /** The cancel request is in flight: every action waits. */
  isCancelling: boolean;
  /** "Pagar pedido pendente": open that order's Pix screen. */
  onPay: () => void;
  /** Cancel the pending order and reserve its lines into the cart (the buyer confirmed). */
  onCancelAndMerge: () => void;
  /** "Voltar" or Escape: close without changes. */
  onClose: () => void;
}

/**
 * `checkout-pending-order-modal`: a buyer with an order awaiting payment who is about to place
 * another sees it here, with the three ways out. Built on Radix Dialog for the focus trap, Escape
 * and `aria-modal`; "Voltar" is the quiet default, cancelling the order takes a second, explicit
 * confirmation.
 */
export function PendingOrderDialog({ order, isCancelling, onPay, onCancelAndMerge, onClose }: PendingOrderDialogProps) {
  const [confirming, setConfirming] = useState(false);
  // Single-fire even when a double click lands before the parent re-renders.
  const fired = useRef(false);

  const fireOnce = (action: () => void) => {
    if (fired.current) return;
    fired.current = true;
    action();
  };

  // A cancel that failed leaves the dialog open: the buyer may confirm again.
  useEffect(() => {
    if (!isCancelling) fired.current = false;
  }, [isCancelling]);

  // A different order (or none) starts from the three actions.
  const orderId = order?.id ?? null;
  const [seenOrderId, setSeenOrderId] = useState(orderId);
  if (seenOrderId !== orderId) {
    setSeenOrderId(orderId);
    setConfirming(false);
  }
  useEffect(() => {
    fired.current = false;
  }, [orderId]);

  const close = () => {
    fired.current = false;
    setConfirming(false);
    onClose();
  };

  const reference = order ? orderReference(order.id) : '';
  const payBy = order ? payByLabel(order.payBy) : null;

  return (
    <DialogPrimitive.Root open={order !== null} onOpenChange={(open) => { if (!open && !isCancelling) close(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-[101] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-[var(--radius)] border border-outline bg-background p-6 shadow-lg"
          data-testid="pending-order-dialog"
        >
          {confirming ? (
            <>
              <DialogPrimitive.Title asChild>
                <Typography variant="h3" as="h2" color="light-bg">Cancelar o pedido {reference}?</Typography>
              </DialogPrimitive.Title>
              <DialogPrimitive.Description asChild>
                <Typography variant="body" color="light-bg">
                  O pedido será cancelado e os itens dele voltam para o seu carrinho, para você fazer um só pedido.
                </Typography>
              </DialogPrimitive.Description>
              <Typography variant="label" className="text-error normal-case tracking-normal">
                Esta ação não pode ser desfeita.
              </Typography>
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setConfirming(false)} disabled={isCancelling}>Manter pedido</Button>
                <Button
                  variant="destructive"
                  onClick={() => fireOnce(onCancelAndMerge)}
                  disabled={isCancelling}
                  isLoading={isCancelling}
                >
                  Sim, cancelar e juntar
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogPrimitive.Title asChild>
                <Typography variant="h3" as="h2" color="light-bg">Você já tem um pedido aguardando pagamento</Typography>
              </DialogPrimitive.Title>
              <DialogPrimitive.Description asChild>
                <div className="flex flex-col gap-1">
                  <Typography variant="body" color="light-bg">
                    Pedido {reference} · {order ? formatPrice(order.total) : ''}
                    {payBy ? ` · pague até ${payBy}` : ''}
                  </Typography>
                  <Typography variant="body" color="light-bg" className="!text-sm">
                    Para fazer outro pedido, pague este ou cancele-o.
                  </Typography>
                </div>
              </DialogPrimitive.Description>
              <div className="flex flex-col gap-3">
                <Button variant="modal" size="modal" onClick={() => fireOnce(onPay)} disabled={isCancelling}>
                  Pagar pedido pendente
                </Button>
                <Button variant="outline" onClick={() => setConfirming(true)} disabled={isCancelling}>
                  Cancelar e juntar ao carrinho
                </Button>
                <Button variant="ghost" onClick={close} disabled={isCancelling}>
                  Voltar
                </Button>
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
