import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/httpError';
import { cn } from '@/lib/utils';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Loader2, Copy, Check, XCircle } from 'lucide-react';
import { appToast } from '@/lib/toast';
import { formatPrice } from '../lib/freight';

interface PixCharge {
  id: string;
  status: string;
  brCode: string;
  brCodeBase64: string;
  devMode: boolean;
  expiresAt: string;
  /** Order total in BRL. */
  amount?: number;
  /** Lifetime the charge was issued with; the bar's full width. */
  expiresInSeconds?: number;
}

/** `mm:ss`, floored, never negative. */
function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** "14:32" in the buyer's local time. */
function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

interface PixModalProps {
  /** The order being paid. The modal is open exactly when this is set. */
  orderId: string | null;
  /**
   * `new`: just placed from the cart. `resume`: reopened for an order still
   * awaiting payment, which shows the same charge (pix-payment-screen
   * "Reopening an unpaid order shows the same payment").
   */
  mode?: 'new' | 'resume';
  /** Closes the modal, from "Fechar e pagar depois" or after a failed charge. */
  onClose: () => void;
  /** "Fazer novo pedido" on an expired charge. Defaults to `onClose`. */
  onNewOrder?: () => void;
  /**
   * Called once, after the "Pagamento confirmado" moment, when the order is
   * confirmed paid. Defaults to `onClose` (useful when the caller re-polls
   * itself, e.g. a page already showing this order).
   */
  onConfirmed?: (orderId: string) => void;
}

const POLL_INTERVAL_MS = 4000;
const ENDING_THRESHOLD_MS = 120_000;
const CONFIRMED_MOMENT_MS = 1000;
const PAID_STATUSES = ['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED'];

export function PixModal({ orderId, mode = 'new', onClose, onNewOrder, onConfirmed }: PixModalProps) {
  const [charge, setCharge] = useState<PixCharge | null>(null);
  const [isLoadingCharge, setIsLoadingCharge] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isExpired, setIsExpired] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [remainingMs, setRemainingMs] = useState(0);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const confirmedRef = useRef(false);
  const expiredCheckRef = useRef(false);

  const isOpen = orderId !== null;

  // Acknowledge the payment on screen, then hand off (immediately when the
  // buyer asked for reduced motion).
  const confirmAndRedirect = (id: string) => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    const leave = () => {
      if (onConfirmed) onConfirmed(id);
      else onClose();
    };
    if (prefersReducedMotion()) {
      leave();
      return;
    }
    setIsConfirmed(true);
    setTimeout(leave, CONFIRMED_MOMENT_MS);
  };

  // Get the order's Pix charge once, when the modal opens: the first call
  // creates it, a reopened order gets the same stored charge back.
  useEffect(() => {
    if (!orderId) {
      // Resetting the charge when the modal's order identity clears is an
      // approved effect use (synchronizing with props, not with an event).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCharge(null);
      confirmedRef.current = false;
      expiredCheckRef.current = false;
      setIsExpired(false);
      setIsConfirmed(false);
      setIsLeaving(false);
      setCopied(false);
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
    // Only the order identity should re-trigger the charge request.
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
        // paid statuses confirm, CANCELLED (the deadline passed, resolved
        // server-side by PaymentExpiryService) shows the expired state.
        if (data.status && data.status !== 'AWAITING_PAYMENT') {
          clearInterval(interval);
          if (PAID_STATUSES.includes(data.status)) {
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

  // Client-driven countdown to the charge's deadline. At zero (and only once)
  // it triggers one authoritative read, which runs the server-side reconcile
  // and resolves the order — cancelled or, if the provider actually saw it
  // paid, confirmed.
  useEffect(() => {
    if (!orderId || !charge || confirmedRef.current) return;
    const deadline = new Date(charge.expiresAt).getTime();
    // The bar's full width is the charge's lifetime, so a reopened charge
    // shows how much of it is already gone; fall back to the time left.
    const lifetime = charge.expiresInSeconds ? charge.expiresInSeconds * 1000 : Math.max(1, deadline - Date.now());
    setTotalMs((prev) => prev ?? lifetime);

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
            } else if (PAID_STATUSES.includes(status)) {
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
    } catch {
      appToast.error('Não foi possível copiar. Selecione e copie o código manualmente.');
    }
  };

  const progressPercent = totalMs ? Math.min(100, Math.max(0, (remainingMs / totalMs) * 100)) : 100;
  const isEnding = remainingMs > 0 && remainingMs <= ENDING_THRESHOLD_MS;
  const title = mode === 'resume' && !isExpired && !isConfirmed ? 'Pedido aguardando pagamento' : 'Pagamento Pix';
  const qrSize = 'w-[min(72vw,300px)] max-w-full';

  let body: React.ReactNode;
  if (isConfirmed) {
    body = (
      <div className={cn(qrSize, 'aspect-square flex flex-col items-center justify-center gap-3')}>
        <Check className="h-24 w-24 text-success" aria-hidden="true" />
        <Typography variant="h3" as="p" color="light-bg">Pagamento confirmado</Typography>
        <Typography variant="body" color="light-bg" className="!text-sm">Abrindo seu pedido…</Typography>
      </div>
    );
  } else if (isExpired) {
    body = (
      <div className="flex flex-col items-center gap-5 w-full">
        <div className={cn(qrSize, 'relative aspect-square bg-white')}>
          {charge && (
            // eslint-disable-next-line @next/next/no-img-element -- data: URI from AbacatePay, not an optimizable asset
            <img src={charge.brCodeBase64} alt="" aria-hidden="true" className="h-full w-full object-contain opacity-20 grayscale" />
          )}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
            <XCircle className="h-14 w-14 text-error" aria-hidden="true" />
            <Typography variant="h2" as="h3" color="light-bg">O tempo para pagar acabou</Typography>
            <Typography variant="body" color="light-bg">O pedido foi cancelado. Seus itens continuam no carrinho.</Typography>
          </div>
        </div>
        <Button variant="outline" onClick={onNewOrder ?? onClose} className={qrSize}>
          Fazer novo pedido
        </Button>
      </div>
    );
  } else if (isLoadingCharge || !charge) {
    body = (
      <div className="flex flex-col items-center gap-4 py-8">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
        <Typography variant="body" color="light-bg">Gerando seu código Pix…</Typography>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col items-center gap-3 w-full">
        {charge.amount != null && (
          <Typography variant="amount" as="p" color="light-bg" className="mb-1">{formatPrice(charge.amount)}</Typography>
        )}

        <div className={cn(qrSize, 'aspect-square bg-white')}>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URI from AbacatePay, not an optimizable asset */}
          <img src={charge.brCodeBase64} alt="QR Code Pix" className="h-full w-full object-contain" />
        </div>

        {isLeaving ? (
          <div className={cn(qrSize, 'flex flex-col gap-2')}>
            <Typography variant="body" color="light-bg" className="text-center">
              O código vale até {formatClock(charge.expiresAt)}. Você pode reabrir pelo Meus Pedidos até lá; depois, o pedido é cancelado.
            </Typography>
            <Button variant="modal" onClick={onClose} className="w-full">Fechar</Button>
            <Button variant="outline" onClick={() => setIsLeaving(false)} className="w-full">Continuar pagando</Button>
          </div>
        ) : (
          <>
            <div className={cn(qrSize, 'flex flex-col gap-2')}>
              <div
                role="progressbar"
                aria-label="Tempo restante para pagamento"
                aria-valuenow={Math.round(progressPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="order-3 sm:order-1 w-full h-1.5 rounded-full bg-umber/10 overflow-hidden"
              >
                <div
                  data-testid="pix-progress-fill"
                  className={cn(
                    'h-full transition-[width,background-color] duration-1000 ease-linear motion-reduce:transition-none',
                    isEnding ? 'bg-warning' : 'bg-primary',
                  )}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <Typography variant="timer" as="p" color="light-bg" className="order-4 sm:order-2">
                Expira em {formatCountdown(remainingMs)}
              </Typography>
              <Button
                variant="secondary"
                onClick={handleCopy}
                className="order-1 sm:order-3 w-full text-white"
              >
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? 'Código copiado' : 'Copiar código Pix'}
              </Button>
              {copied && (
                <Typography variant="body" color="light-bg" className="order-2 sm:order-4 !text-sm">
                  Cole na opção Pix Copia e Cola do seu banco.
                </Typography>
              )}
            </div>

            {charge.devMode && (
              <Button variant="main" onClick={handleSimulate} disabled={isSimulating} isLoading={isSimulating} className={qrSize}>
                Simular pagamento (modo de testes)
              </Button>
            )}

            <div className="flex items-center gap-2 text-umber">
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <Typography variant="body" color="inherit" className="!text-sm">Aguardando o pagamento…</Typography>
            </div>

            <Button variant="outline" onClick={() => setIsLeaving(true)} className={qrSize}>
              Fechar e pagar depois
            </Button>
          </>
        )}
      </div>
    );
  }

  // Escape / backdrop: never a silent exit. While paying it asks first (the
  // "Fechar e pagar depois" step); once expired it means "Fazer novo pedido";
  // during the confirmation moment it does nothing.
  const handleDismiss = () => {
    if (isConfirmed) return;
    if (isExpired) {
      (onNewOrder ?? onClose)();
      return;
    }
    if (charge) {
      setIsLeaving(true);
      return;
    }
    onClose();
  };

  return (
    <FeedbackModal isOpen={isOpen} onClose={handleDismiss} title={title} hideCloseButton type="custom">
      <div className="flex flex-col items-center justify-center mt-2 w-full">{body}</div>
    </FeedbackModal>
  );
}
