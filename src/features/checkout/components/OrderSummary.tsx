import React, { useState } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { useCartStore } from '@/store/useCartStore';

interface OrderSummaryProps {
  onFinish: () => void;
  isAuthenticated: boolean;
}

export function OrderSummary({ onFinish, isAuthenticated }: OrderSummaryProps) {
  const { items } = useCartStore();
  const subtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const [coupon, setCoupon] = useState('');

  const formatPrice = (price: number) => 
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

  const handleApplyCoupon = () => {
    // Mock coupon logic
    // We would use a toast here ideally
    alert('Cupom aplicado com sucesso!'); 
  };

  return (
    <div className="flex flex-col gap-6 border border-outline rounded-[var(--radius)] p-6 bg-surface">
      <Typography variant="h3" color="light-bg" className="font-headline">
        Resumo do Pedido
      </Typography>

      <div className="flex gap-2 items-center">
        <Input 
          placeholder="Cupom de desconto" 
          value={coupon} 
          onChange={(e) => setCoupon(e.target.value)} 
          className="flex-1"
          variant="onLightBG"
        />
        <Button variant="secondary" onClick={handleApplyCoupon}>Inserir</Button>
      </div>

      <div className="flex flex-col gap-2 border-t border-outline pt-4">
        <div className="flex justify-between">
          <Typography variant="body" color="light-bg">Subtotal</Typography>
          <Typography variant="body" color="light-bg" className="font-bold">{formatPrice(subtotal)}</Typography>
        </div>
        <div className="flex justify-between">
          <Typography variant="body" color="light-bg">Frete</Typography>
          <Typography variant="body" color="light-bg" className="font-bold text-opacity-50">Calcular no Checkout</Typography>
        </div>
      </div>

      <div className="border-t border-outline pt-4 flex justify-between items-center">
        <Typography variant="h4" color="light-bg" className="font-headline">Total</Typography>
        <Typography variant="h3" color="light-bg" className="font-headline font-bold text-primary">
          {formatPrice(subtotal)}
        </Typography>
      </div>

      <div className="flex flex-col gap-2 mt-4">
        {!isAuthenticated && (
          <Typography variant="label" color="light-bg" className="text-center text-error mb-2">
            Você precisa ter uma conta para realizar seu pedido.
          </Typography>
        )}
        <Button onClick={onFinish} size="lg" className="w-full">
          {isAuthenticated ? 'Finalizar Compra' : 'Crie sua conta aqui e finalize sua compra'}
        </Button>
      </div>
    </div>
  );
}
