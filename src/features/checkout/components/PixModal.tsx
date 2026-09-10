import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/http-error';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Loader2, Copy, Check } from 'lucide-react';
import { appToast } from '@/lib/toast';

interface PixCharge {
  id: string;
  status: string;
  brCode: string;
  brCodeBase64: string;
  devMode: boolean;
}

interface PixModalProps {
  /** The just-placed order's id. The modal is open exactly when this is set. */
  orderId: string | null;
  onClose: () => void;
  /**
   * Called once, the moment the order is confirmed paid (poll or simulate) —
   * navigate, refetch, clear the cart, whatever the call site needs. Defaults
   * to `onClose` (useful when the caller re-polls itself, e.g. a page already
   * showing this order).
   */
  onConfirmed?: (orderId: string) => void;
}

const POLL_INTERVAL_MS = 4000;

export function PixModal({ orderId, onClose, onConfirmed }: PixModalProps) {
  const [charge, setCharge] = useState<PixCharge | null>(null);
  const [isLoadingCharge, setIsLoadingCharge] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [copied, setCopied] = useState(false);
  const confirmedRef = useRef(false);

  const isOpen = orderId !== null;

  const confirmAndRedirect = (id: string) => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    if (onConfirmed) onConfirmed(id);
    else onClose();
  };

  // Create the real AbacatePay PIX charge once, when the modal opens.
  useEffect(() => {
    if (!orderId) {
      // Resetting the charge when the modal's order identity clears is an
      // approved effect use (synchronizing with props, not with an event).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCharge(null);
      confirmedRef.current = false;
      return;
    }
    setIsLoadingCharge(true);
    axios.post(`/api/orders/${orderId}/pix`)
      .then((res) => {
        setCharge(res.data.data);
      })
      .catch((err: unknown) => {
        appToast.error(apiErrorMessage(err, 'Erro ao gerar código Pix.'));
        onClose();
      })
      .finally(() => setIsLoadingCharge(false));
    // Only the order identity should re-trigger charge creation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  // Poll our own order status — covers a real webhook confirming payment
  // (production, or a dev tunnel registered with AbacatePay) without the
  // buyer needing to do anything.
  useEffect(() => {
    if (!orderId || !charge) return;
    const interval = setInterval(async () => {
      try {
        const res = await axios.get(`/api/orders/${orderId}`);
        const { data } = res.data;
        // Any status other than AWAITING_PAYMENT is terminal for this modal:
        // the order is no longer awaiting payment, so stop polling. Every such
        // A status of PAYMENT_APPROVED or beyond means the order is paid, so
        // confirm and redirect. If it became CANCELLED, we also close it but
        // shouldn't call confirmAndRedirect (the page behind will see it's cancelled).
        if (data.status && data.status !== 'AWAITING_PAYMENT') {
          clearInterval(interval);
          if (['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED'].includes(data.status)) {
            confirmAndRedirect(orderId);
          } else {
            onClose();
          }
        }
      } catch {
        // transient — the next tick retries
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, charge]);

  const handleSimulate = async () => {
    if (!orderId || !charge) return;
    setIsSimulating(true);
    try {
      await axios.post(`/api/orders/${orderId}/pix/simulate`, { chargeId: charge.id });
      confirmAndRedirect(orderId);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao simular pagamento.'));
    } finally {
      setIsSimulating(false);
    }
  };

  const handleCopy = async () => {
    if (!charge) return;
    try {
      await navigator.clipboard.writeText(charge.brCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      appToast.error('Não foi possível copiar. Selecione e copie o código manualmente.');
    }
  };

  return (
    <FeedbackModal
      isOpen={isOpen}
      onClose={onClose}
      title="Pagamento Pix"
      hideCloseButton
    >
      <div className="flex flex-col items-center justify-center gap-6 mt-4 w-full">
        {isLoadingCharge || !charge ? (
          <div className="flex flex-col items-center gap-4 py-8">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <Typography variant="body" className="text-on-surface opacity-70">
              Gerando seu código Pix...
            </Typography>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-6 w-full">
            <Typography variant="body" className="text-on-surface opacity-80 max-w-sm text-center">
              Abra o app do seu banco e escaneie o QRCode abaixo ou copie a chave Pix Copia e Cola.
            </Typography>

            <div className="w-48 h-48 bg-white p-2 rounded-lg flex items-center justify-center border-2 border-primary border-dashed">
              {/* eslint-disable-next-line @next/next/no-img-element -- data: URI from AbacatePay, not an optimizable asset */}
              <img src={charge.brCodeBase64} alt="QR Code Pix" className="w-full h-full object-contain" />
            </div>

            <div className="w-full max-w-sm flex items-center gap-2 bg-surface-container p-2 rounded-md border border-outline">
              <div className="flex-1 overflow-hidden">
                <p className="truncate text-sm font-mono text-on-surface opacity-70">
                  {charge.brCode}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={handleCopy} className="flex-shrink-0">
                {copied ? <Check className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
            </div>

            {charge.devMode && (
              <Button variant="main" onClick={handleSimulate} disabled={isSimulating} isLoading={isSimulating} className="w-full max-w-sm">
                Simular pagamento (modo de testes)
              </Button>
            )}

            <div className="flex items-center gap-2 mt-4 text-primary animate-pulse">
              <Loader2 className="w-4 h-4 animate-spin" />
              <Typography variant="label" className="font-bold">Aguardando confirmação do pagamento...</Typography>
            </div>

            <div className="mt-4 w-full max-w-sm flex flex-col items-center gap-1.5">
              <Button variant="outline" onClick={onClose} className="w-full">
                Continuar depois
              </Button>
              <Typography variant="label" className="text-on-surface opacity-60 normal-case tracking-normal text-center">
                Seu pedido fica salvo em “Meus Pedidos” — você pode voltar e pagar quando quiser.
              </Typography>
            </div>
          </div>
        )}
      </div>
    </FeedbackModal>
  );
}
