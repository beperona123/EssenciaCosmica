import React, { useState } from 'react';
import axios from 'axios';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { useCartStore } from '@/store/useCartStore';
import { appToast } from '@/lib/toast';

interface ShippingOption {
  serviceId: number;
  name: string;
  carrier: string | null;
  price: number;
  deliveryDays: number | null;
  estimated: boolean;
}

export function ShippingCalculator() {
  const { items, checkoutCep, setCheckoutCep, setCheckoutShippingCost } = useCartStore();
  const [cep, setCep] = useState(checkoutCep || '');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<ShippingOption | null>(null);

  const handleCalculate = async () => {
    if (cep.length !== 8) return;
    setIsLoading(true);
    try {
      const res = await axios.post('/api/shipping/quote', {
        cep,
        lines: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      });
      const [option] = res.data.data.options as ShippingOption[];
      if (!option) return;
      setResult(option);
      setCheckoutCep(cep);
      setCheckoutShippingCost(option.price);
    } catch {
      appToast.error('Não foi possível calcular o frete para este CEP.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 border border-outline rounded-[var(--radius)] p-4 lg:p-6 bg-surface">
      <Typography variant="h2" color="light-bg">
        Calcule seu frete
      </Typography>
      <div className="flex gap-4 items-end">
        <div className="flex-1">
          <CepInput
            value={cep}
            onAccept={(val) => setCep(val.replace(/\D/g, ''))}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!isLoading && cep.length === 8) {
                  handleCalculate();
                }
              }
            }}
            variant="onLightBG"
            className="h-10"
          />
        </div>
        <Button
          variant="subtleHighlight"
          onClick={handleCalculate}
          disabled={isLoading || cep.length !== 8}
          className="h-10 w-24 lg:w-32"
        >
          {isLoading ? 'Calculando...' : 'Calcular'}
        </Button>
      </div>

      {result && (
        <div className="mt-2 flex flex-col gap-1 justify-end rounded-sm">
          <div className="flex justify-between items-center">
            <Typography variant="body" color="light-bg" className="font-body">
              {result.carrier ? `${result.carrier} — ${result.name}` : result.name}
            </Typography>
            <Typography variant="body" color="light-bg" className="font-bold">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(result.price)}
            </Typography>
          </div>
          {result.deliveryDays !== null && (
            <Typography variant="label" color="light-bg" className="font-body opacity-70">
              Entrega em {result.deliveryDays} dias úteis
            </Typography>
          )}
          {result.estimated && (
            <Typography variant="label" color="light-bg" className="font-body opacity-70">
              Frete estimado — o valor pode mudar
            </Typography>
          )}
        </div>
      )}
    </div>
  );
}
