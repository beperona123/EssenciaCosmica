import React, { useState } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { calculateShipping, ShippingResult } from '@/services/mocks/superFreteApi';
import { useCartStore } from '@/store/useCartStore';

export function ShippingCalculator() {
  const { checkoutCep, setCheckoutCep } = useCartStore();
  const [cep, setCep] = useState(checkoutCep || '');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<ShippingResult | null>(null);

  const handleCalculate = async () => {
    if (cep.length !== 8) return;
    setIsLoading(true);
    try {
      const data = await calculateShipping(cep);
      setResult(data);
      setCheckoutCep(cep);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 border border-outline rounded-[var(--radius)] p-4">
      <Typography variant="h4" color="light-bg" className="font-headline">
        Calcule seu frete
      </Typography>
      <div className="flex gap-2 items-end">
        <div className="flex-1">
          <CepInput
            value={cep}
            onAccept={(val) => setCep(val.replace(/\D/g, ''))}
            variant="onLightBG"
          />
        </div>
        <Button 
          onClick={handleCalculate} 
          disabled={isLoading || cep.length !== 8}
          className="h-10"
        >
          {isLoading ? 'Calculando...' : 'Calcular'}
        </Button>
      </div>

      {result && (
        <div className="mt-2 flex flex-col gap-1 bg-surface-container p-3 rounded-[var(--radius)]">
          <div className="flex justify-between items-center">
            <Typography variant="body" color="light-bg" className="font-body">
              {result.address}
            </Typography>
            <Typography variant="body" color="light-bg" className="font-headline font-bold">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(result.price)}
            </Typography>
          </div>
          <Typography variant="label" color="light-bg" className="font-body opacity-70">
            Entrega em {result.deliveryDays} dias úteis
          </Typography>
        </div>
      )}
    </div>
  );
}
