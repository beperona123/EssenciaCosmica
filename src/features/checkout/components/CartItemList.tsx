import React, { useState, useEffect, useRef } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Trash2 } from 'lucide-react';
import { useCartStore, CartItem } from '@/store/useCartStore';
import { useCartReservations } from '../hooks/useCartReservations';
import { capToGrant } from '../lib/reservationCap';
import { atProductLimit, productLimitControlLabel } from '../lib/productLimit';
import { ProductLimitNotice } from './ProductLimitNotice';
import { appToast } from '@/lib/toast';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import Image from 'next/image';
import { ProductImagePlaceholder } from '@/reusable/ui/ProductImagePlaceholder';
import { productHref } from '@/features/products/lib/productHref';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/reusable/ui/table";

interface CartItemRowProps {
  item: CartItem;
  /** What the server charges per unit now; the stored price when no quote says otherwise. */
  unitPrice: number;
}

function CartItemRow({ item, unitPrice }: CartItemRowProps) {
  const { updateQuantity, removeItem } = useCartStore();
  const { reserve } = useCartReservations();
  const { pending: isReserving, run: runReserve } = useAsyncGuard();
  const [localQuantity, setLocalQuantity] = useState(item.quantity);
  // Reserving again may lower the line in the store; follow it, or the
  // debounced write below would put the old quantity back.
  const [storedQuantity, setStoredQuantity] = useState(item.quantity);
  if (item.quantity !== storedQuantity) {
    setStoredQuantity(item.quantity);
    setLocalQuantity(item.quantity);
  }
  const [capMessage, setCapMessage] = useState<string | null>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);

  const atLimit = atProductLimit(localQuantity);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

  useEffect(() => {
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

  const releaseHold = () => {
    void reserve({ productId: item.productId, quantity: 0 }).catch(() => {});
  };

  const handleDecrease = () => {
    if (localQuantity === 1) {
      releaseHold();
      removeItem(item.productId);
    } else {
      setCapMessage(null);
      setLocalQuantity(prev => prev - 1);
    }
  };

  // Single-fire: while a reserve request is in flight the stepper is disabled and
  // a second click is a no-op, so rapid `+` taps can't race the granted quantity.
  // At the limit the control is only marked unavailable: a tap explains itself with a toast and
  // sends nothing (a disabled control would swallow the tap in silence).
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

  const handleRemove = () => {
    releaseHold();
    removeItem(item.productId);
  };

  return (
    <>
    <TableRow className={`hover:bg-transparent ${atLimit ? '' : 'border-b border-outline'}`}>
      <TableCell className="p-1 lg:p-4 align-bottom">
        <div className="flex gap-2 lg:gap-4 items-end flex-1">
          {/* U-18: the image and the name open the product. */}
          <Link
            href={productHref({ slug: item.slug, id: item.productId })}
            aria-label={item.name}
            className="relative block w-16 h-16 lg:w-64 lg:h-64 rounded-md overflow-hidden flex-shrink-0 bg-surface-container"
          >
            {item.image ? (
              <Image src={item.image} alt={item.name} fill className="object-cover" unoptimized />
            ) : (
              <ProductImagePlaceholder label={item.name} className="h-full w-full" />
            )}
          </Link>
          <div className="flex flex-col gap-0.5 lg:gap-1 overflow-hidden min-w-0">
            <Typography variant="label" color="light-bg" className="opacity-80 text-[8px] lg:text-xs break-words whitespace-normal">
              {item.category}
            </Typography>
            <Link href={productHref({ slug: item.slug, id: item.productId })} className="hover:underline underline-offset-4">
              <Typography variant="h4" as="span" color="highlight-light-bg" className="lg:font-headline lg:text-4xl text-xs sm:text-sm leading-tight line-clamp-2 break-words whitespace-normal">
                {item.name}
              </Typography>
            </Link>
          </div>
        </div>
      </TableCell>

      <TableCell className="p-1 lg:p-4 align-bottom hidden md:table-cell">
        <Typography variant="body" color="light-bg" className="opacity-70 text-xs lg:text-base">
          {formatPrice(unitPrice)}
        </Typography>
      </TableCell>

      <TableCell className="p-1 lg:p-4 align-bottom w-20 lg:w-auto">
        <div className="flex flex-col items-center gap-1">
          <button aria-label="Remover" onClick={handleRemove} disabled={isReserving} className="flex justify-center items-center cursor-pointer text-error opacity-60 hover:opacity-100 transition-opacity disabled:opacity-30 disabled:cursor-not-allowed">
            <Trash2 className="w-4 h-4 lg:w-5 lg:h-5" />
          </button>
          <div className="flex items-center border border-outline rounded-md">
            <button aria-label="-" onClick={handleDecrease} disabled={isReserving} className="px-1.5 lg:px-3 py-0.5 lg:py-1 text-black hover:text-secondary cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed">-</button>
            <span className="w-4 lg:w-8 text-center text-black font-body text-xs lg:text-base">{localQuantity}</span>
            <button aria-label={atLimit ? productLimitControlLabel() : "+"} aria-disabled={atLimit || undefined} onClick={handleIncrease} disabled={isReserving} className="px-1.5 lg:px-3 py-0.5 lg:py-1 text-black hover:text-secondary cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:text-black">+</button>
          </div>
          {capMessage && !atLimit && (
            <Typography
              as="span"
              variant="label"
              role="alert"
              className="text-error text-[9px] lg:text-xs normal-case tracking-normal text-center"
            >
              {capMessage}
            </Typography>
          )}
        </div>
      </TableCell>

      <TableCell className="p-1 lg:p-4 align-bottom text-right min-w-16">
        <div className="flex items-center justify-end gap-2 lg:gap-6">
          <Typography variant="body" color="light-bg" className="font-bold text-xs sm:text-sm lg:text-base whitespace-nowrap">
            {formatPrice(unitPrice * localQuantity)}
          </Typography>
        </div>
      </TableCell>
    </TableRow>
    {atLimit && (
      <TableRow className="border-b border-outline hover:bg-transparent">
        <TableCell colSpan={4} className="p-1 pb-3 lg:px-4">
          <ProductLimitNotice tone="light" />
        </TableCell>
      </TableRow>
    )}
    </>
  );
}

interface CartItemListProps {
  /** Unit price per product from the latest server quote. */
  quotedUnitPrices?: Record<string, number>;
}

export function CartItemList({ quotedUnitPrices = {} }: CartItemListProps) {
  const { items } = useCartStore();

  return (
    <div className="flex flex-col bg-transparent rounded-[var(--radius)] border border-outline p-4 lg:p-6 overflow-hidden w-full">
      <Typography variant="h2" color="light-bg" className="pr-4">
        Itens
      </Typography>
      <Table className="w-full">
        <TableHeader className="[&_tr]:border-outline opacity-70">
          <TableRow className="hover:bg-transparent">
            <TableHead className="p-1 lg:p-4 w-[40%] md:w-auto">
              <Typography variant="label" color="light-bg" className="font-bold text-[10px] sm:text-xs lg:text-sm">Produto</Typography>
            </TableHead>
            <TableHead className="hidden md:table-cell p-1 lg:p-4">
              <Typography variant="label" color="light-bg" className="font-bold text-[10px] sm:text-xs lg:text-sm">Preço unit.</Typography>
            </TableHead>
            <TableHead className="p-1 lg:p-4 text-center w-[30%] md:w-auto">
              <Typography variant="label" color="light-bg" className="font-bold text-[10px] sm:text-xs lg:text-sm">Qtd</Typography>
            </TableHead>
            <TableHead className="text-right p-1 lg:p-4 w-[30%] md:w-auto">
              <Typography variant="label" color="light-bg" className="font-bold text-[10px] sm:text-xs lg:text-sm">Preço</Typography>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map(item => (
            <CartItemRow key={item.productId} item={item} unitPrice={quotedUnitPrices[item.productId] ?? item.price} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
