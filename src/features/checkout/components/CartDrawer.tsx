"use client";

import React from 'react';
import Image from 'next/image';
import { ProductImagePlaceholder } from '@/reusable/ui/ProductImagePlaceholder';
import { Lock, RefreshCw, X } from 'lucide-react';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { RoughDrawer, type RoughPaperOptions } from '@/reusable/ui/RoughDrawer';
import { ReservationCountdown } from '@/reusable/ui/ReservationCountdown';
import { useCartStore, CartItem } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';
import { capToGrant } from '@/features/checkout/lib/reservationCap';
import { atProductLimit, productLimitControlLabel } from '@/features/checkout/lib/productLimit';
import { ProductLimitNotice } from '@/features/checkout/components/ProductLimitNotice';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast } from '@/lib/toast';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { productHref } from '@/features/products/lib/productHref';

const formatPrice = (price: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

function CartDrawerItem({ item, isUnreserved, onNavigate }: { item: CartItem; isUnreserved: boolean; onNavigate: () => void }) {
  const { updateQuantity, removeItem } = useCartStore();
  const { reserve } = useCartReservations();
  const { pending: isReserving, run: runReserve } = useAsyncGuard();
  const [capMessage, setCapMessage] = React.useState<string | null>(null);
  const [localQuantity, setLocalQuantity] = React.useState(item.quantity);
  // Reserving again may lower the line in the store; follow it, or the
  // debounced write below would put the old quantity back.
  const [storedQuantity, setStoredQuantity] = React.useState(item.quantity);
  if (item.quantity !== storedQuantity) {
    setStoredQuantity(item.quantity);
    setLocalQuantity(item.quantity);
  }
  const debounceRef = React.useRef<NodeJS.Timeout | null>(null);

  React.useEffect(() => {
    if (localQuantity !== item.quantity) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        updateQuantity(item.productId, localQuantity);
      }, 300);
    }
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [localQuantity, item.quantity, item.productId, updateQuantity]);

  const atLimit = atProductLimit(localQuantity);

  const handleDecrease = () => {
    if (localQuantity === 1) {
      removeItem(item.productId);
    } else {
      setCapMessage(null);
      setLocalQuantity((prev) => prev - 1);
    }
  };

  // Same rule as the cart page: reserve the next unit first and keep what the server granted. At the
  // limit the control is only marked unavailable, so a tap says why (toast) instead of doing nothing.
  const handleIncrease = () => {
    if (atLimit) {
      appToast.productLimit();
      return;
    }
    return runReserve(async () => {
      const desired = localQuantity + 1;
      try {
        const { granted, limitReached } = await reserve({ productId: item.productId, quantity: desired });
        const { nextQuantity, outcome, message, limitReached: cutByLimit } = capToGrant({
          existing: localQuantity,
          desired,
          granted,
          limitReached,
        });
        setLocalQuantity(Math.max(1, nextQuantity));
        if (cutByLimit) appToast.productLimit();
        setCapMessage(outcome === 'full' || cutByLimit ? null : message);
      } catch {
        setCapMessage('Não foi possível reservar o estoque. Tente novamente.');
      }
    });
  };

  return (
    <li className="grid grid-cols-[72px_1fr] gap-4 border-b border-white/10 py-4 last:border-b-0 lg:grid-cols-[80px_1fr]">
      {/* Product media is served straight from the CDN (`/media/<hash>.<ext>`, immutable cache) or a pasted
          URL from any host: `unoptimized` skips `/_next/image`, so no host ever needs `remotePatterns`. */}
      {/* U-18: the image and the name open the product; the drawer closes on the way. */}
      <Link href={productHref({ slug: item.slug, id: item.productId })} onClick={onNavigate} className="shrink-0">
        {item.image ? (
        <Image
          src={item.image}
          alt={item.name}
          width={96}
          height={96}
          unoptimized
          className="h-[72px] w-[72px] shrink-0 rounded-md object-cover lg:h-20 lg:w-20"
        />
        ) : (
          <ProductImagePlaceholder label={item.name} className="h-[72px] w-[72px] shrink-0 rounded-md lg:h-20 lg:w-20" />
        )}
      </Link>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Typography variant="label" color="dark-bg" className="!text-xs opacity-70">
            {item.category}
          </Typography>
          {isUnreserved && (
            <span className="rounded border border-outline/30 bg-white/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-on-surface/80">
              Prioridade liberada
            </span>
          )}
        </div>
        <Link href={productHref({ slug: item.slug, id: item.productId })} onClick={onNavigate} className="w-fit hover:underline underline-offset-4">
          <Typography variant="h3" color="dark-bg" className="!text-base break-words">
            {item.name}
          </Typography>
        </Link>
        <div className="flex items-center justify-between gap-3">
          <div className="flex h-11 items-center rounded-md border border-white/55 text-white">
            <button
              type="button"
              aria-label="-"
              disabled={isReserving}
              onClick={handleDecrease}
              className="h-11 w-11 cursor-pointer text-xl disabled:cursor-not-allowed disabled:opacity-40"
            >
              -
            </button>
            <span className="w-6 text-center font-body text-sm">{localQuantity}</span>
            <button
              type="button"
              aria-label={atLimit ? productLimitControlLabel() : '+'}
              aria-disabled={atLimit || undefined}
              disabled={isReserving}
              onClick={handleIncrease}
              className="h-11 w-11 cursor-pointer text-xl aria-disabled:opacity-40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              +
            </button>
          </div>
          <Typography variant="body" color="dark-bg" className="!text-base font-medium tabular-nums">
            {formatPrice(item.price * localQuantity)}
          </Typography>
        </div>
        {atLimit && <ProductLimitNotice tone="dark" />}
        {capMessage && !atLimit && (
          <Typography as="p" variant="body" color="dark-bg" role="alert" className="!text-xs leading-snug">
            {capMessage}
          </Typography>
        )}
        <button
          type="button"
          onClick={() => removeItem(item.productId)}
          className="min-h-8 w-fit cursor-pointer font-body text-xs text-on-surface/80 underline"
        >
          Remover
        </button>
      </div>
    </li>
  );
}

function ReservationBanner({
  status,
  secondsLeft,
  onReserveAgain,
  isReserving,
}: {
  status: string;
  secondsLeft: number | null;
  onReserveAgain: () => void;
  isReserving: boolean;
}) {
  if (status === 'reserved' || status === 'ending') {
    return (
      <div
        data-testid="cart-drawer-banner"
        data-state="reserved"
        className="mt-4 flex flex-col gap-1.5 rounded-[var(--radius)] border border-success/40 bg-success/15 p-3 text-success-container"
      >
        <ReservationCountdown
          secondsLeft={secondsLeft}
          className="bg-transparent p-0 text-sm font-medium text-success-container"
        />
        <Typography variant="body" color="inherit" className="!text-xs opacity-85">
          Se o tempo terminar, você não perde o carrinho: basta clicar em reservar novamente para checar a disponibilidade no estoque.
        </Typography>
      </div>
    );
  }
  if (status === 'unreserved') {
    return (
      <div
        data-testid="cart-drawer-banner"
        data-state="unreserved"
        className="mt-4 flex flex-col gap-2 rounded-[var(--radius)] border border-warning/45 bg-warning/15 p-3 text-warning-container"
      >
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <Typography variant="body" color="inherit" className="!text-sm font-medium">
            Reserva expirada
          </Typography>
        </div>
        <Typography variant="body" color="inherit" className="!text-sm opacity-90">
          A reserva temporária dos seus itens expirou. Se os produtos ainda estiverem disponíveis no estoque, reservamos novamente para você sem problema.
        </Typography>
        <Button
          variant="main"
          onClick={onReserveAgain}
          disabled={isReserving}
          className="h-12 w-full bg-warning text-void-black hover:shadow-none"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {isReserving ? 'Reservando...' : 'Reservar novamente meu carrinho'}
        </Button>
      </div>
    );
  }
  return null;
}

function CartDrawerContent({ onClose }: { onClose: () => void }) {
  const { items } = useCartStore();
  const { secondsLeft, status, lastOutcome, reserveAgain } = useCartReservations();
  const [isReserving, setIsReserving] = React.useState(false);

  const totalQuantity = items.reduce((acc, item) => acc + item.quantity, 0);
  const subtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const handleReserveAgain = async () => {
    setIsReserving(true);
    try {
      await reserveAgain();
    } finally {
      setIsReserving(false);
    }
  };

  const emptyMessage =
    lastOutcome?.kind === 'soldOut'
      ? 'Que pena! Os produtos do seu carrinho esgotaram no estoque'
      : 'Seu carrinho está vazio';

  return (
    <>
      <div className="flex items-center gap-3">
        <Typography variant="h3" color="dark-bg" as="h2" className="flex-1">
          Meu Carrinho
        </Typography>
        {totalQuantity > 0 && (
          <Typography variant="body" color="dark-bg" className="!text-sm opacity-70">
            {totalQuantity === 1 ? '1 item' : `${totalQuantity} itens`}
          </Typography>
        )}
        <button
          type="button"
          aria-label="Fechar carrinho"
          onClick={onClose}
          className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20 active:bg-white/25"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 pb-12 text-center">
          <Typography variant="body" color="dark-bg" className="opacity-80">
            {emptyMessage}
          </Typography>
          <Link href="/produtos" onClick={onClose} className="flex w-full flex-col items-center justify-center">
            <Button variant="main" size="lg">
              Confira nossos Produtos
            </Button>
          </Link>
        </div>
      ) : (
        <>
          <ReservationBanner
            status={status}
            secondsLeft={secondsLeft}
            onReserveAgain={handleReserveAgain}
            isReserving={isReserving}
          />

          {lastOutcome?.kind === 'partial' && (
            <div className="mt-3 flex flex-col gap-1 rounded-[var(--radius)] border border-outline/30 bg-white/5 px-4 py-2">
              <Typography variant="body" color="dark-bg" className="!text-sm font-medium">
                Alguns itens foram ajustados de acordo com o estoque disponível:
              </Typography>
              <div className="flex flex-col gap-0.5 text-xs opacity-85">
                {lastOutcome.changes.map((c) => (
                  <div key={c.productId}>
                    {c.granted === 0
                      ? `${c.name}: esgotado`
                      : `${c.name}: você queria ${c.wanted}, restam ${c.granted}`}
                  </div>
                ))}
              </div>
            </div>
          )}

          <ul data-testid="cart-drawer-list" className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {items.map((item) => (
              <CartDrawerItem key={item.productId} item={item} isUnreserved={status === 'unreserved'} onNavigate={onClose} />
            ))}
          </ul>

          <div
            data-testid="cart-drawer-footer"
            className="grid grid-cols-[auto_1fr] items-center gap-4 border-t border-white/15 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4"
          >
            <div className="flex flex-col">
              <Typography variant="body" color="dark-bg" className="!text-xs opacity-75">
                Subtotal
              </Typography>
              <Typography variant="amount" color="dark-bg" className="!text-2xl">
                {formatPrice(subtotal)}
              </Typography>
            </div>
            <Link href="/carrinho" onClick={onClose} className="flex w-full">
              <Button variant="main" className="h-14 w-full text-base">
                Finalizar Compra
              </Button>
            </Link>
          </div>
        </>
      )}
    </>
  );
}

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOverlayEnter?: () => void;
}

/**
 * Torn-paper tuning for the cart. Edit the numbers here; anything removed falls back to
 * `DEFAULT_ROUGH_PAPER` in RoughDrawer.tsx.
 */
const CART_PAPER: Partial<RoughPaperOptions> = {
  backScale: 1.02, // paper behind: 1 = same size as the front, 1.01 = 1% bigger
  frequency: 0.014, // higher = finer, more random edges; lower = bigger, smoother tears
  octaves: 4, // extra layers of fine detail
  scale: 36, // tear depth in px
  seed: 2, // different seed = different tear pattern
};

/** Cart panel: right drawer from `lg` up, bottom sheet below. */
export function CartDrawer({ isOpen, onClose, onOverlayEnter }: CartDrawerProps) {
  const placement = useBreakpoint() === 'desktop' ? 'right' : 'bottom';

  return (
    <RoughDrawer
      isOpen={isOpen}
      onClose={onClose}
      placement={placement}
      label="Meu carrinho"
      onOverlayEnter={onOverlayEnter}
      paper={CART_PAPER}
    >
      <CartDrawerContent onClose={onClose} />
    </RoughDrawer>
  );
}
