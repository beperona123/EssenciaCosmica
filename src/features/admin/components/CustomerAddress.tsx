import React from 'react';
import { Typography } from '@/reusable/ui/typography';

export interface CustomerAddressData {
  street: string;
  number: string;
  complement?: string | null;
  district: string;
  city: string;
  state: string;
  cep: string;
}

// Renderiza em duas linhas de bloco para evitar que complemento e bairro fiquem colados inline
export function CustomerAddress({ address }: { address: CustomerAddressData }) {
  return (
    <div className="flex flex-col gap-1">
      <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber">
        {`${address.street}, ${address.number}${address.complement ? `, ${address.complement}` : ''}`}
      </Typography>
      <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber">
        {`${address.district} — ${address.city}, ${address.state} — ${address.cep}`}
      </Typography>
    </div>
  );
}
