import React, { useState, useEffect, useRef } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Trash2 } from 'lucide-react';
import { useCartStore, CartItem } from '@/store/useCartStore';
import Image from 'next/image';

interface CartItemRowProps {
  item: CartItem;
}

function CartItemRow({ item }: CartItemRowProps) {
  const { updateQuantity, removeItem } = useCartStore();
  const [localQuantity, setLocalQuantity] = useState(item.quantity);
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

  const handleDecrease = () => {
    if (localQuantity === 1) {
      removeItem(item.productId);
    } else {
      setLocalQuantity(prev => prev - 1);
    }
  };

  const handleIncrease = () => {
    setLocalQuantity(prev => prev + 1);
  };

  const handleRemove = () => {
    removeItem(item.productId);
  };

  return (
    <div className="flex justify-between items-center py-4 border-b border-outline gap-4">
      <div className="flex gap-4 items-center flex-1">
        <div className="relative w-20 h-20 bg-surface-container rounded-md overflow-hidden flex-shrink-0">
          <Image src={item.image} alt={item.name} fill className="object-cover" unoptimized />
        </div>
        <div className="flex flex-col">
          <Typography variant="label" color="light-bg" className="opacity-70">
            {item.category}
          </Typography>
          <Typography variant="body" color="light-bg" className="font-headline font-bold">
            {item.name}
          </Typography>
        </div>
      </div>

      <div className="flex items-center gap-6">
        <div className="flex items-center border border-outline rounded-md">
          <button aria-label="-" onClick={handleDecrease} className="px-3 py-1 text-black hover:bg-surface-container transition-colors">-</button>
          <span className="w-8 text-center text-black font-body">{localQuantity}</span>
          <button aria-label="+" onClick={handleIncrease} className="px-3 py-1 text-black hover:bg-surface-container transition-colors">+</button>
        </div>

        <div className="flex flex-col items-end min-w-[100px]">
          <Typography variant="label" color="light-bg" className="opacity-70">
            {formatPrice(item.price)} un.
          </Typography>
          <Typography variant="body" color="light-bg" className="font-bold">
            {formatPrice(item.price * localQuantity)}
          </Typography>
        </div>

        <button aria-label="Remover" onClick={handleRemove} className="text-error opacity-70 hover:opacity-100 transition-opacity p-2">
          <Trash2 className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export function CartItemList() {
  const { items } = useCartStore();

  return (
    <div className="flex flex-col bg-surface rounded-[var(--radius)] border border-outline p-6">
      <div className="hidden md:flex justify-between border-b border-outline pb-4 opacity-70">
        <Typography variant="label" color="light-bg" className="font-bold flex-1">Produto</Typography>
        <div className="flex justify-end gap-12 text-black">
          <Typography variant="label" color="light-bg" className="font-bold">Quantidade</Typography>
          <Typography variant="label" color="light-bg" className="font-bold mr-10">Total</Typography>
        </div>
      </div>
      <div className="flex flex-col">
        {items.map(item => (
          <CartItemRow key={item.productId} item={item} />
        ))}
      </div>
    </div>
  );
}
