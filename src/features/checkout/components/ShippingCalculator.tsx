import React, { useState } from 'react';
import axios from 'axios';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { useCartStore } from '@/store/useCartStore';
import { appToast } from '@/lib/toast';
import { formatFreight, shippingOptionLabel, type ShippingOption } from '../lib/freight';

/** "01310-100" for display. */
const formatCep = (cep: string) => `${cep.slice(0, 5)}-${cep.slice(5)}`;

/** "Correios PAC, chega em 5 a 8 dias úteis." (or just the name when there is no estimate). */
function previewDetail(option: ShippingOption): string {
  const label = shippingOptionLabel(option);
  if (option.deliveryRangeMin != null && option.deliveryRangeMax != null) {
    return option.deliveryRangeMin === option.deliveryRangeMax
      ? `${label}, chega em ${option.deliveryRangeMin} dias úteis.`
      : `${label}, chega em ${option.deliveryRangeMin} a ${option.deliveryRangeMax} dias úteis.`;
  }
  if (option.deliveryDays != null) return `${label}, chega em ${option.deliveryDays} dias úteis.`;
  return `${label}.`;
}

export function ShippingCalculator() {
  const { items, checkoutCep, setCheckoutCep, setCheckoutShippingCost } = useCartStore();
  const [cep, setCep] = useState(checkoutCep || '');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<ShippingOption | null>(null);
  const [pricedCep, setPricedCep] = useState<string | null>(null);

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
      setPricedCep(cep);
      setCheckoutCep(cep);
      setCheckoutShippingCost(option.price);
    } catch {
      appToast.error('Não foi possível calcular o frete para este CEP.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 border border-outline rounded-[var(--radius)] p-4 lg:p-6 bg-transparent">
      <Typography variant="h2" color="light-bg">
        Calcule seu frete
      </Typography>
      <div className="flex gap-4 items-end">
        <div className="flex-1">
          <CepInput
            value={cep}
            aria-label="CEP"
            placeholder="00000-000"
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

      {result && pricedCep && (
        <div className="mt-2 flex flex-col gap-1">
          <div className="flex justify-between items-center gap-3">
            <Typography variant="body" color="light-bg">
              Para o CEP {formatCep(pricedCep)}
            </Typography>
            <Typography
              variant="body"
              color={result.price === 0 ? 'inherit' : 'light-bg'}
              className={result.price === 0 ? 'font-bold text-success' : 'font-bold tabular-nums'}
            >
              {formatFreight(result.price)}
            </Typography>
          </div>
          <Typography variant="body" color="light-bg" className="!text-xs lg:!text-sm">
            {previewDetail(result)} O valor final é calculado para o seu endereço de entrega.
          </Typography>
        </div>
      )}
    </div>
  );
}
