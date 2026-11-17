import React, { useState } from 'react';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Button } from '@/reusable/ui/button';
import { PixPaymentPanel, PixPanelPhase, pixPanelTitle } from './PixPaymentPanel';

interface PixModalProps {
  /** The order being paid. The modal is open exactly when this is set. */
  orderId: string | null;
  /**
   * `new`: just placed from the cart. `resume`: reopened for an order still
   * awaiting payment, which shows the same charge (pix-payment-screen
   * "Reopening an unpaid order shows the same payment").
   */
  mode?: 'new' | 'resume';
  /**
   * Closes the modal: "Fechar e pagar depois", Escape or a backdrop click
   * (immediately, no confirmation step — the order page states the deadline),
   * or a failed charge.
   */
  onClose: () => void;
  /** "Fazer novo pedido" on an expired charge. Defaults to `onClose`. */
  onNewOrder?: () => void;
  /**
   * Called once, after the "Pagamento confirmado" moment, when the order is
   * confirmed paid. Defaults to `onClose`.
   */
  onConfirmed?: (orderId: string) => void;
  /** True while closing to pay later triggers navigation to the order page. */
  isClosing?: boolean;
}

/** The checkout's Pix payment: `PixPaymentPanel` in the store's feedback modal. */
export function PixModal({ orderId, mode = 'new', onClose, onNewOrder, onConfirmed, isClosing = false }: PixModalProps) {
  const [phase, setPhase] = useState<PixPanelPhase>('loading');
  const newOrder = onNewOrder ?? onClose;

  // Escape / backdrop: during the confirmation moment or pending close it does
  // nothing; once expired it means "Fazer novo pedido"; otherwise it leaves like
  // "Fechar e pagar depois".
  const handleDismiss = () => {
    if (phase === 'confirmed' || isClosing) return;
    if (phase === 'expired') {
      newOrder();
      return;
    }
    onClose();
  };

  return (
    <FeedbackModal isOpen={orderId !== null} onClose={handleDismiss} title={pixPanelTitle(mode, phase)} hideCloseButton type="custom">
      <div className="flex flex-col items-center justify-center mt-2 w-full">
        {orderId && (
          <PixPaymentPanel
            // A new order starts from a clean panel.
            key={orderId}
            orderId={orderId}
            mode={mode}
            variant="modal"
            onConfirmed={onConfirmed ?? (() => onClose())}
            onNewOrder={newOrder}
            onChargeError={onClose}
            onUnexpectedStatus={onClose}
            onPhaseChange={setPhase}
            footer={
              <Button
                variant="outline"
                isLoading={isClosing}
                onClick={() => { if (!isClosing) onClose(); }}
                className="w-[min(72vw,300px)] max-w-full"
              >
                Fechar e pagar depois
              </Button>
            }
          />
        )}
      </div>
    </FeedbackModal>
  );
}
