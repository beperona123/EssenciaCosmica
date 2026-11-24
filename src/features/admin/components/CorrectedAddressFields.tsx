"use client";

import React, { useEffect, useRef } from 'react';
import { Input } from '@/reusable/ui/input';
import { Label } from '@/reusable/ui/label';
import { Typography } from '@/reusable/ui/typography';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { StateSelect } from '@/reusable/ui/form-inputs/StateSelect';
import { useCepLookup } from '@/features/address/hooks/useCepLookup';
import { CEP_NOT_FOUND_MESSAGE } from '@/features/address/hooks/useCepAutofill';

export interface CorrectedAddressForm {
  cep: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export const EMPTY_CORRECTED_ADDRESS: CorrectedAddressForm = {
  cep: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
};

const FIELD = 'border-umber text-umber';

/**
 * The admin's corrected delivery address when re-creating an order
 * (`order-recreation`). Typing a CEP fills the rest from the lookup
 * (`address-cep-autofill`), and the UF comes only from the 27. The server
 * re-checks the CEP on submit.
 */
export function CorrectedAddressFields({
  value,
  onChange,
}: {
  value: CorrectedAddressForm;
  onChange: (next: CorrectedAddressForm) => void;
}) {
  const { status, lookup } = useCepLookup();
  const lastLooked = useRef<string | null>(null);
  // Latest value/onChange for the async fill, without re-running the effect.
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const update = (patch: Partial<CorrectedAddressForm>) => onChange({ ...value, ...patch });

  useEffect(() => {
    const digits = value.cep.replace(/\D/g, '');
    if (digits.length !== 8 || digits === lastLooked.current) {
      if (digits.length !== 8) lastLooked.current = null;
      return;
    }
    lastLooked.current = digits;
    void lookup(value.cep).then((outcome) => {
      if (outcome?.status !== 'found') return;
      const { address } = outcome;
      const current = latest.current.value;
      latest.current.onChange({
        ...current,
        // A CEP covering a whole city has no street or district: keep what the admin typed.
        street: address.street || current.street,
        district: address.neighborhood || current.district,
        city: address.city,
        state: address.state,
      });
    });
  }, [value.cep, lookup]);

  const field = (id: keyof CorrectedAddressForm, label: string, className = '') => (
    <div className={`flex flex-col gap-1 ${className}`}>
      <Label htmlFor={`corrected-${id}`} className="text-umber text-xs">{label}</Label>
      <Input
        id={`corrected-${id}`}
        value={value[id]}
        onChange={(e) => update({ [id]: e.target.value })}
        className={FIELD}
      />
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor="corrected-cep" className="text-umber text-xs">CEP</Label>
        <CepInput
          id="corrected-cep"
          value={value.cep}
          onAccept={(cep) => update({ cep })}
          className={FIELD}
          aria-describedby="corrected-cep-status"
        />
        <Typography
          id="corrected-cep-status"
          role="status"
          aria-live="polite"
          variant="label"
          color="light-bg"
          className="text-xs normal-case tracking-normal text-umber"
        >
          {status === 'not_found' ? CEP_NOT_FOUND_MESSAGE
            : status === 'unavailable' ? 'Busca de CEP indisponível — preencha manualmente.'
            : status === 'loading' ? 'Buscando endereço…'
            : ''}
        </Typography>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="corrected-state" className="text-umber text-xs">UF</Label>
        <StateSelect
          id="corrected-state"
          value={value.state}
          onChange={(state) => update({ state })}
          className={FIELD}
        />
      </div>
      {field('street', 'Rua', 'sm:col-span-2')}
      {field('number', 'Número')}
      {field('complement', 'Complemento (opcional)')}
      {field('district', 'Bairro')}
      {field('city', 'Cidade')}
    </div>
  );
}
