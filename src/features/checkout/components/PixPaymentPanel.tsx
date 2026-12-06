import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { cn } from '@/lib/utils';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Loader2, Copy, Check, XCircle } from 'lucide-react';
import { appToast } from '@/lib/toast';
import { formatPrice } from '../lib/freight';
import { PAID_ORDER_STATUSES, PIX_EXPIRY_CANCELLATION_REASON } from '@/lib/constants/order-status';
import { useCartStore } from '@/store/useCartStore';
import { registerPixScreen } from '../hooks/usePixScreen';
import { requestPixCharge, type PixCharge } from '../lib/requestPixCharge';


/** What the panel is showing, so a host (the checkout modal) can title and dismiss it. */
export type PixPanelPhase = 'loading' | 'awaiting' | 'expired' | 'confirmed';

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

/** The title both hosts show for a phase (pix-payment-screen). */
export function pixPanelTitle(mode: 'new' | 'resume', phase: PixPanelPhase): string {
  return mode === 'resume' && phase !== 'expired' && phase !== 'confirmed' ? 'Pedido aguardando pagamento' : 'Pagamento Pix';
}

export interface PixPaymentPanelProps {
  orderId: string;
  /**
   * `new`: just placed from the cart. `resume`: an order still awaiting
   * payment, which shows the same charge (pix-payment-screen "Reopening an
   * unpaid order shows the same payment").
   */
  mode?: 'new' | 'resume';
  /**
   * `modal`: inside the checkout `PixModal`, which owns the title; a confirmed
   * payment is acknowledged for a moment before `onConfirmed`. `inline`: on the
   * order page, with its own heading; a confirmed payment is handed to the page
   * at once, which switches to its paid state in place.
   */
  variant?: 'modal' | 'inline';
  /** States the time the code is valid until and that the order is cancelled after it. */
  showDeadline?: boolean;
  /** Called once when the order is confirmed paid. */
  onConfirmed: (orderId: string) => void;
  /** "Fazer novo pedido" on an expired charge. */
  onNewOrder: () => void;
  /** The Pix deadline passed and the order was cancelled (the order page refreshes itself). */
  onExpired?: () => void;
  /** The charge couldn't be fetched (already toasted). */
  onChargeError?: () => void;
  /** A status this panel doesn't handle: neither awaiting, paid, nor cancelled at the Pix deadline. Called once. */
  onUnexpectedStatus?: () => void;
  onPhaseChange?: (phase: PixPanelPhase) => void;
  /** Extra actions under the waiting line, while awaiting (the modal's "Fechar e pagar depois"). */
  footer?: React.ReactNode;
}

const POLL_INTERVAL_MS = 4000;
const ENDING_THRESHOLD_MS = 120_000;
const CONFIRMED_MOMENT_MS = 1000;
/**
 * Cancelled because the Pix deadline passed: `PaymentExpiryService` always
 * records `PIX_EXPIRY_CANCELLATION_REASON`. Any other cancellation — the order
 * was paid and the store then cancelled it between two polls — is not an
 * expired charge, and goes to `onUnexpectedStatus`.
 */
function cancelledAtDeadline(order: { status?: string; cancellationReason?: string | null } | undefined): boolean {
  return order?.status === 'CANCELLED' && order.cancellationReason === PIX_EXPIRY_CANCELLATION_REASON;
}

/** Paid, or paid and since replaced: either way the charge is settled. */
const SETTLED_STATUSES: readonly string[] = [...PAID_ORDER_STATUSES, 'REPLACED'];

/**
 * The Pix payment for one order: amount, QR code, copy, countdown, polling
 * for the confirmation, and the expired and confirmed states. Shared by the
 * checkout modal and the order page (profile-routes-and-order-payment D3).
 */
export function PixPaymentPanel({
  orderId,
  mode = 'new',
  variant = 'modal',
  showDeadline = false,
  onConfirmed,
  onNewOrder,
  onExpired,
  onChargeError,
  onUnexpectedStatus,
  onPhaseChange,
  footer,
}: PixPaymentPanelProps) {
  const [charge, setCharge] = useState<PixCharge | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isExpired, setIsExpired] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [remainingMs, setRemainingMs] = useState(0);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const confirmedRef = useRef(false);
  // The poll and the at-deadline read may both see the final status: act on it once.
  const settledRef = useRef(false);
  const expiredCheckRef = useRef(false);

  const phase: PixPanelPhase = isConfirmed ? 'confirmed' : isExpired ? 'expired' : charge ? 'awaiting' : 'loading';
  useEffect(() => {
    onPhaseChange?.(phase);
    if (phase === 'expired') onExpired?.();
    // Report phase changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Acknowledge the payment, then hand off: in the modal after a short
  // "Pagamento confirmado" moment (none with reduced motion), inline at once.
  const confirm = (id: string) => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    if (variant === 'inline' || prefersReducedMotion()) {
      onConfirmed(id);
      return;
    }
    setIsConfirmed(true);
    setTimeout(() => onConfirmed(id), CONFIRMED_MOMENT_MS);
  };

  // Paid statuses confirm; a cancellation at the deadline shows the expired
  // state; anything else is handed back to the host. Only the first call acts.
  const handleFinalStatus = (data: { status?: string; cancellationReason?: string | null } | undefined) => {
    // Still awaiting (or unreadable): nothing is final yet, so keep polling.
    if (!data?.status || data.status === 'AWAITING_PAYMENT' || settledRef.current) return;
    settledRef.current = true;
    if (SETTLED_STATUSES.includes(data.status ?? '')) {
      confirm(orderId);
    } else if (cancelledAtDeadline(data)) {
      setIsExpired(true);
    } else {
      onUnexpectedStatus?.();
    }
  };

  // No expiry dialog over a Pix screen (cart-stock-reservation).
  useEffect(() => registerPixScreen(), []);

  // Get the order's Pix charge once: the first call creates it, a reopened
  // order gets the same stored charge back. In-flight requests are deduplicated
  // across mounts/screens, and the active flag discards results if unmounted.
  useEffect(() => {
    let active = true;
    requestPixCharge(orderId)
      .then((loaded) => {
        if (!active) return;
        setCharge(loaded);
        // The cart waiting on this order learns when it can stop waiting.
        useCartStore.getState().notePendingOrderDeadline(orderId, loaded.expiresAt);
      })
      .catch((err: unknown) => {
        if (!active) return;
        appToast.error(apiErrorMessage(err, 'Erro ao gerar código Pix.'));
        onChargeError?.();
      });
    return () => {
      active = false;
    };
    // Only the order identity should re-trigger the charge request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);


  // Poll our own order status — covers a real webhook confirming payment
  // (production, or a dev tunnel registered with AbacatePay) without the
  // buyer needing to do anything.
  useEffect(() => {
    if (!charge) return;
    const poll = async () => {
      // The at-deadline read may already have settled the order.
      if (settledRef.current) {
        clearInterval(interval);
        return;
      }
      try {
        const res = await axios.get(`/api/orders/${orderId}`);
        const { data } = res.data;
        // Any status other than AWAITING_PAYMENT is final here (handleFinalStatus).
        handleFinalStatus(data);
        if (settledRef.current) clearInterval(interval);
      } catch {
        // transient — the next tick retries
      }
    };
    // `poll` catches its own errors, so the tick may drop its promise.
    const interval = setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, charge]);

  // Client-driven countdown to the charge's deadline. At zero (and only once)
  // it triggers one authoritative read, which runs the server-side reconcile
  // and resolves the order — cancelled or, if the provider actually saw it
  // paid, confirmed.
  useEffect(() => {
    if (!charge || confirmedRef.current) return;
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
            handleFinalStatus(res.data?.data);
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
    if (!charge) return;
    setIsSimulating(true);
    try {
      // Only asks AbacatePay's sandbox to mark the charge paid. Confirmation then arrives
      // exactly as for a real payment — AbacatePay's webhook — and the regular poll above
      // picks it up (environment-tiers).
      await axios.post(`/api/orders/${orderId}/pix/simulate`);
      appToast.info('Pagamento simulado. Aguardando a confirmação do pagamento…');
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
            <Typography variant="body" color="light-bg">O pedido foi cancelado. Você pode comprar os mesmos itens de novo.</Typography>
          </div>
        </div>
        <Button variant="outline" onClick={onNewOrder} className={qrSize}>
          Fazer novo pedido
        </Button>
      </div>
    );
  } else if (!charge) {
    body = (
      <div className="flex flex-col items-center gap-4 py-8">
        <Loader2 className="w-10 h-10 animate-spin motion-reduce:animate-none text-primary" aria-hidden="true" />
        <Typography variant="body" color="light-bg">Gerando seu código Pix…</Typography>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col items-center gap-3 w-full">
        {charge.amount != null && (
          <Typography variant="amount" as="p" color="light-bg" className="mb-1">{formatPrice(charge.amount)}</Typography>
        )}

        {/* The QR is the hero; the countdown drains along its bottom edge, so
            the time left reads as part of the code itself. */}
        <div className={cn(qrSize, 'flex flex-col bg-white')}>
          <div className="aspect-square">
            {/* eslint-disable-next-line @next/next/no-img-element -- data: URI from AbacatePay, not an optimizable asset */}
            <img src={charge.brCodeBase64} alt="QR Code Pix" className="h-full w-full object-contain" />
          </div>
          <div
            role="progressbar"
            aria-label="Tempo restante para pagamento"
            aria-valuenow={Math.round(progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-1.5 bg-umber/10 overflow-hidden"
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
        </div>

        <div className={cn(qrSize, 'flex flex-col gap-2')}>
          <Typography variant="timer" as="p" color="light-bg">
            Expira em {formatCountdown(remainingMs)}
          </Typography>
          <Button variant="secondary" onClick={handleCopy} className="w-full text-white">
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? 'Código copiado' : 'Copiar código Pix'}
          </Button>
          {copied && (
            <Typography variant="body" color="light-bg" className="!text-sm">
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

        {showDeadline && (
          <Typography variant="body" color="light-bg" className={cn(qrSize, '!text-sm text-center')}>
            O código vale até {formatClock(charge.expiresAt)}. Depois disso, o pedido é cancelado.
          </Typography>
        )}

        {footer}
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <section
        aria-labelledby={`pix-panel-${orderId}`}
        className="w-full max-w-[420px] mx-auto flex flex-col items-center gap-4 border border-umber rounded-[var(--radius)] px-4 py-6"
      >
        <Typography variant="h3" as="h2" color="light-bg" id={`pix-panel-${orderId}`} className="text-center">
          {pixPanelTitle(mode, phase)}
        </Typography>
        {body}
      </section>
    );
  }
  return body;
}
