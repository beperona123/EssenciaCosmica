import React, { useState } from 'react';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Button } from '@/reusable/ui/button';
import { PixPaymentPanel, PixPanelPhase, pixPanelTitle } from './PixPaymentPanel';

interface PixModalProps {
  orderId: string | null;
  // new: pedido recém-criado; resume: reabertura de pedido ainda pendente exibindo a mesma cobrança
  mode?: 'new' | 'resume';
  onClose: () => void;
  onNewOrder?: () => void;
  onConfirmed?: (orderId: string) => void;
  isClosing?: boolean;
}

export function PixModal({ orderId, mode = 'new', onClose, onNewOrder, onConfirmed, isClosing = false }: PixModalProps) {
  const [phase, setPhase] = useState<PixPanelPhase>('loading');
  const newOrder = onNewOrder ?? onClose;

  // Ignora Escape/backdrop durante confirmação ou fechamento; após expirar aciona novo pedido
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
            // Força remontagem limpa do painel ao trocar de pedido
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
