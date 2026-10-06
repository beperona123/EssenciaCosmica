import React, { useState, useEffect, useRef } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Trash2 } from 'lucide-react';
import { Button } from '@/reusable/ui/button';
import { useCartStore, CartItem } from '@/store/useCartStore';
import { useCartReservations } from '../hooks/useCartReservations';
import { capToGrant } from '../lib/reservationCap';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import Image from 'next/image';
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
}

function CartItemRow({ item }: CartItemRowProps) {
  const { updateQuantity, removeItem } = useCartStore();
  const { reserve, shortfalls } = useCartReservations();
  const shortfall = shortfalls?.find((s) => s.productId === item.productId);
  const { pending: isReserving, run: runReserve } = useAsyncGuard();
  const [localQuantity, setLocalQuantity] = useState(item.quantity);
  const [capMessage, setCapMessage] = useState<string | null>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);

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
  const handleIncrease = () =>
    runReserve(async () => {
      const desired = localQuantity + 1;
      try {
        const { granted } = await reserve({ productId: item.productId, quantity: desired });
        const { nextQuantity, outcome, message } = capToGrant({
          existing: localQuantity,
          desired,
          granted,
        });
        setLocalQuantity(Math.max(1, nextQuantity));
        setCapMessage(outcome === 'full' ? null : message);
      } catch {
        setCapMessage('Não foi possível reservar o estoque. Tente novamente.');
      }
    });

  // After "Reservar novamente", a line the batch can no longer cover in full
  // is flagged here and can be trimmed to what was granted in one tap.
  const handleAdjustToGranted = () =>
    runReserve(async () => {
      if (!shortfall) return;
      const granted = Math.max(1, shortfall.granted);
      try {
        await reserve({ productId: item.productId, quantity: granted });
        setCapMessage(null);
        setLocalQuantity(granted);
      } catch {
        setCapMessage('Não foi possível reservar o estoque. Tente novamente.');
      }
    });

  const handleRemove = () => {
    releaseHold();
    removeItem(item.productId);
  };

  return (
    <TableRow className="border-b border-outline hover:bg-transparent">
      <TableCell className="p-1 lg:p-4 align-bottom">
        <div className="flex gap-2 lg:gap-4 items-end flex-1">
          <div className="relative w-16 h-16 lg:w-64 lg:h-64 rounded-md overflow-hidden flex-shrink-0 bg-surface-container">
            {item.image && (
              <Image src={item.image} alt={item.name} fill className="object-cover" unoptimized />
            )}
          </div>
          <div className="flex flex-col gap-0.5 lg:gap-1 overflow-hidden min-w-0">
            <Typography variant="label" color="light-bg" className="opacity-80 text-[8px] lg:text-xs break-words whitespace-normal">
              {item.category}
            </Typography>
            <Typography variant="h4" as="span" color="highlight-light-bg" className="lg:font-headline lg:text-4xl text-xs sm:text-sm leading-tight line-clamp-2 break-words whitespace-normal">
              {item.name}
            </Typography>
          </div>
        </div>
      </TableCell>

      <TableCell className="p-1 lg:p-4 align-bottom hidden md:table-cell">
        <Typography variant="body" color="light-bg" className="opacity-70 text-xs lg:text-base">
          {formatPrice(item.price)}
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
            <button aria-label="+" onClick={handleIncrease} disabled={isReserving} className="px-1.5 lg:px-3 py-0.5 lg:py-1 text-black hover:text-secondary cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed">+</button>
          </div>
          {shortfall && !capMessage && (
            <div role="alert" className="flex flex-col items-center gap-1">
              <Typography as="span" variant="body" color="inherit" className="text-error !text-[10px] lg:!text-xs text-center">
                {shortfall.granted === 0
                  ? 'Este lote esgotou.'
                  : shortfall.granted === 1
                    ? 'Só resta 1 unidade deste lote.'
                    : `Só restam ${shortfall.granted} unidades deste lote.`}
              </Typography>
              {shortfall.granted > 0 ? (
                <Button type="button" variant="subtleHighlight" size="sm" onClick={handleAdjustToGranted} disabled={isReserving}>
                  Ajustar para {shortfall.granted}
                </Button>
              ) : (
                <Button type="button" variant="subtleHighlight" size="sm" onClick={handleRemove} disabled={isReserving}>
                  Remover item
                </Button>
              )}
            </div>
          )}
          {capMessage && (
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
            {formatPrice(item.price * localQuantity)}
          </Typography>
        </div>
      </TableCell>
    </TableRow>
  );
}

export function CartItemList() {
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
              <Typography variant="label" color="light-bg" className="font-bold text-[10px] sm:text-xs lg:text-sm">Preço uni.</Typography>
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
            <CartItemRow key={item.productId} item={item} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
