import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/httpError';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Loader2, Copy, Check, XCircle } from 'lucide-react';
import { appToast } from '@/lib/toast';

interface PixCharge {
  id: string;
  status: string;
  brCode: string;
  brCodeBase64: string;
  devMode: boolean;
  expiresAt: string;
}

/** `mm:ss`, floored, never negative. */
function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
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
  const [isExpired, setIsExpired] = useState(false);
  const [remainingMs, setRemainingMs] = useState(0);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const confirmedRef = useRef(false);
  const expiredCheckRef = useRef(false);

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
      expiredCheckRef.current = false;
      setIsExpired(false);
      setTotalMs(null);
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
        // the order is no longer awaiting payment, so stop polling. A status
        // of PAYMENT_APPROVED or beyond means the order is paid, so confirm
        // and redirect. CANCELLED (the PIX deadline passed, resolved server-
        // side by PaymentExpiryService) shows the expired state in place —
        // never redirects to the success view.
        if (data.status && data.status !== 'AWAITING_PAYMENT') {
          clearInterval(interval);
          if (['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED'].includes(data.status)) {
            confirmAndRedirect(orderId);
          } else if (data.status === 'CANCELLED') {
            setIsExpired(true);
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

  // Client-driven countdown to the charge's deadline. Ticks the displayed
  // remaining time every second; at zero (and only once) it triggers one
  // authoritative read, which runs the server-side reconcile and resolves
  // the order — cancelled or, if the provider actually saw it paid,
  // confirmed. A provider hiccup there just leaves the order unresolved for
  // this tick; the regular poll above picks it up on a later cycle.
  useEffect(() => {
    if (!orderId || !charge || confirmedRef.current) return;
    const deadline = new Date(charge.expiresAt).getTime();
    const initial = Math.max(1, deadline - Date.now());
    // Capture the countdown's starting duration once (for the progress bar's
    // fraction) — a functional update keeps this idempotent across re-runs of
    // this effect instead of needing a separate ref just to guard it.
    setTotalMs((prev) => prev ?? initial);

    const tick = () => {
      const remaining = deadline - Date.now();
      setRemainingMs(remaining);
      if (remaining <= 0 && !expiredCheckRef.current && !confirmedRef.current) {
        expiredCheckRef.current = true;
        axios.get(`/api/orders/${orderId}`)
          .then((res) => {
            const status = res.data?.data?.status;
            if (status === 'CANCELLED') {
              setIsExpired(true);
            } else if (['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED'].includes(status)) {
              confirmAndRedirect(orderId);
            }
          })
          .catch(() => {
            // transient — the regular poll retries
          });
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, charge]);

  const handleSimulate = async () => {
    if (!orderId || !charge) return;
    setIsSimulating(true);
    try {
      // Only asks AbacatePay's sandbox to mark the charge paid. Confirmation then arrives
      // exactly as for a real payment — AbacatePay's webhook — and the regular poll above
      // picks it up (environment-tiers).
      await axios.post(`/api/orders/${orderId}/pix/simulate`);
      appToast.info('Pagamento simulado. Aguardando a confirmação da AbacatePay…');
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

  const pixProgressPercent = totalMs
    ? Math.min(100, Math.max(0, (remainingMs / totalMs) * 100))
    : 100;

  return (
    <FeedbackModal
      isOpen={isOpen}
      onClose={onClose}
      title="Pagamento Pix"
      hideCloseButton
    >
      <div className="flex flex-col items-center justify-center gap-6 mt-4 w-full">
        {isExpired ? (
          <div className="flex flex-col items-center gap-4 py-8 text-center">
            <XCircle className="w-16 h-16 text-error" />
            <Typography variant="h2" className="text-on-surface">
              O pagamento expirou
            </Typography>
            <Typography variant="body" className="text-on-surface opacity-70 max-w-sm">
              O prazo para pagar esse código Pix acabou e o pedido foi cancelado. Você pode
              fazer um novo pedido quando quiser.
            </Typography>
            <Button variant="outline" onClick={onClose} className="mt-2">
              Fechar
            </Button>
          </div>
        ) : isLoadingCharge || !charge ? (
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

            <div className="w-full max-w-sm flex flex-col items-center gap-1.5">
              <Typography variant="label" className="text-primary font-bold">
                Expira em {formatCountdown(remainingMs)}
              </Typography>
              <div
                role="progressbar"
                aria-label="Tempo restante para pagamento"
                aria-valuenow={Math.round(pixProgressPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="w-full h-1.5 rounded-full bg-surface-container overflow-hidden"
              >
                <div
                  className="h-full bg-primary transition-[width] duration-1000 ease-linear"
                  style={{ width: `${pixProgressPercent}%` }}
                />
              </div>
            </div>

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
