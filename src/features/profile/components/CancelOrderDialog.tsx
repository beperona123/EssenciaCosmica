"use client";

import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';

interface CancelOrderDialogProps {
  isOpen: boolean;
  /** The cancel request is in flight. */
  isCancelling: boolean;
  onConfirm: () => void;
  /** "Manter pedido" or Escape. */
  onClose: () => void;
}

/**
 * `checkout-pending-order-modal`: confirmation before the buyer cancels their own unpaid order.
 * Radix Dialog gives the focus trap, Escape and `aria-modal`; keeping the order is the quiet default
 * and the destructive action is styled apart.
 */
export function CancelOrderDialog({ isOpen, isCancelling, onConfirm, onClose }: CancelOrderDialogProps) {
  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => { if (!open && !isCancelling) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-[101] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-[var(--radius)] border border-outline bg-background p-6 shadow-lg"
          data-testid="cancel-order-dialog"
        >
          <DialogPrimitive.Title asChild>
            <Typography variant="h3" as="h2" color="light-bg">Cancelar este pedido?</Typography>
          </DialogPrimitive.Title>
          <DialogPrimitive.Description asChild>
            <Typography variant="body" color="light-bg">
              Os itens reservados voltam ao estoque e o código Pix deste pedido deixa de valer.
            </Typography>
          </DialogPrimitive.Description>
          <Typography variant="label" className="text-error normal-case tracking-normal">
            Esta ação não pode ser desfeita.
          </Typography>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose} disabled={isCancelling}>Manter pedido</Button>
            <Button variant="destructive" onClick={onConfirm} disabled={isCancelling} isLoading={isCancelling}>
              Sim, cancelar pedido
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
