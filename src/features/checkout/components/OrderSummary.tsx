import React, { useState } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { useCartStore } from '@/store/useCartStore';
import { appToast } from '@/lib/toast';
import { mockPromotions, Promotion, DiscountType } from '../schemas/checkout.mock';

interface OrderSummaryProps {
  onFinish: () => void;
  isAuthenticated: boolean;
}

export function OrderSummary({ onFinish, isAuthenticated }: OrderSummaryProps) {
  const { items, checkoutShippingCost } = useCartStore();
  const subtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const [coupon, setCoupon] = useState('');
  const [appliedPromotions, setAppliedPromotions] = useState<Promotion[]>([]);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

  const handleApplyCoupon = () => {
    if (!coupon.trim()) return;

    const promo = mockPromotions.find(p => p.code === coupon.trim().toUpperCase());

    if (!promo) {
      appToast.error('Cupom inválido ou expirado.');
      return;
    }

    if (appliedPromotions.some(p => p.id === promo.id)) {
      appToast.warning('Este cupom já foi aplicado.');
      return;
    }

    if (promo.minimumSubtotal && subtotal < promo.minimumSubtotal) {
      appToast.error(`Este cupom exige um valor mínimo de ${formatPrice(promo.minimumSubtotal)}.`);
      return;
    }

    setAppliedPromotions([...appliedPromotions, promo]);
    appToast.success('Cupom aplicado com sucesso!');
    setCoupon('');
  };

  const shippingCost = checkoutShippingCost || 0;

  const validAppliedPromotions = appliedPromotions.filter(promo => {
    if (promo.minimumSubtotal && subtotal < promo.minimumSubtotal) return false;
    return true;
  });

  const automaticPromotions = mockPromotions.filter(promo => {
    if (!promo.isAutomatic || !promo.isActive) return false;
    if (promo.minimumSubtotal && subtotal < promo.minimumSubtotal) return false;
    return true;
  });

  const allActivePromotions = [...validAppliedPromotions, ...automaticPromotions].filter(
    (promo, index, self) => self.findIndex(p => p.id === promo.id) === index
  );

  let totalDiscount = 0;
  allActivePromotions.forEach(promo => {
    if (promo.discountType === DiscountType.PERCENTAGE) {
      totalDiscount += subtotal * (promo.value / 100);
    } else {
      totalDiscount += promo.value;
    }
  });

  const finalTotal = subtotal + shippingCost - totalDiscount;

  return (
    <div className="flex flex-col gap-6 border border-outline rounded-[var(--radius)] p-4 lg:p-6 bg-surface h-full">
      <Typography variant="h2" color="light-bg">
        Resumo do Pedido
      </Typography>

      <div className="flex gap-2 items-center">
        <Input
          placeholder="Cupom de desconto"
          value={coupon}
          onChange={(e) => setCoupon(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleApplyCoupon();
            }
          }}
          className="flex-1 h-10"
          variant="onLightBG"
        />
        <Button variant="subtleHighlight" onClick={handleApplyCoupon} className="h-10 w-24 lg:w-32">Inserir</Button>
      </div>

      <div className="flex flex-col gap-3 border-t border-outline pt-4 flex-1">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <Typography variant="body" color="light-bg">Subtotal</Typography>
            <Typography variant="body" color="light-bg">{formatPrice(subtotal)}</Typography>
          </div>
          <div className="flex flex-col gap-1">
            {items.map(item => (
              <div key={item.productId} className="flex justify-between opacity-60">
                <Typography variant="label" color="inherit" className="truncate pr-4 text-xs lg:text-sm">{item.name}</Typography>
                <Typography variant="label" color="inherit" className="whitespace-nowrap text-xs lg:text-sm">
                  {item.quantity} x {formatPrice(item.price)}
                </Typography>
              </div>
            ))}
          </div>
        </div>
        {checkoutShippingCost !== null && (
          <div className="flex justify-between">
            <Typography variant="body" color="light-bg">Frete</Typography>
            <Typography variant="body" color="light-bg">{formatPrice(checkoutShippingCost)}</Typography>
          </div>
        )}

        {allActivePromotions.map(promo => {
          const discountValue = promo.discountType === DiscountType.PERCENTAGE
            ? subtotal * (promo.value / 100)
            : promo.value;

          return (
            <div key={promo.id} className="flex flex-col text-green-700">
              <div className="flex justify-between w-full">
                <Typography variant="label" color="inherit" className="text-sm lg:text-base max-w-[50%] break-words pr-2">
                  {promo.code ? `Cupom ${promo.name}` : `Desconto ${promo.name}`}
                </Typography>
                <Typography variant="label" color="inherit" className="text-sm lg:text-base max-w-[50%] text-right">- {formatPrice(discountValue)}</Typography>
              </div>
              <Typography variant="label" color="inherit" className="opacity-70 text-[10px] lg:text-xs max-w-[50%]">
                {promo.description}
              </Typography>
            </div>
          );
        })}
      </div>

      <div className="border-t border-outline pt-4 flex flex-col">
        <div className="flex justify-between items-center">
          <Typography variant="body" className="font-bold text-black">Total</Typography>
          <Typography variant="body" className="font-bold text-black text-base lg:text-2xl">
            {formatPrice(finalTotal > 0 ? finalTotal : 0)}
          </Typography>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Typography variant="body" color="light-bg" className="text-center opacity-70">
          Pagamento somente no Pix à vista
        </Typography>
        <Button onClick={onFinish} variant="main" size="lg">
          {isAuthenticated ? 'Realizar Pagamento' : 'Crie sua conta para finalizar a compra'}
        </Button>
      </div>
    </div>
  );
}
