"use client";

import React from 'react';
import { AddressData } from '../schemas/profile.schema';
import { Typography } from '@/reusable/ui/typography';
import { Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AddressCardProps {
  address: AddressData;
  onEdit: () => void;
}

export function AddressCard({ address, onEdit }: AddressCardProps) {
  return (
    <div
      onClick={onEdit}
      className={cn(
        "relative flex flex-col gap-2 p-6 border border-black/10 rounded-xl cursor-pointer group transition-all",
        "hover:bg-black/5"
      )}
    >
      {address.isMain && (
        <div className="absolute top-4 right-4 px-2 py-1 bg-secondary-container/20 rounded-full">
          <Typography variant="label" color="light-bg" className="text-[10px] text-secondary-container">Endereço principal</Typography>
        </div>
      )}

      <div className="pr-20">
        <Typography variant="body" color="light-bg" className="font-medium text-lg">
          {address.street}, {address.number}
        </Typography>
      </div>

      <Typography variant="body" color="light-bg" className="opacity-80">
        {address.complement && `${address.complement} - `}
        {address.neighborhood}
      </Typography>

      <Typography variant="body" className="opacity-80">
        {address.city} - {address.state}
      </Typography>
      
      <Typography variant="body" className="opacity-60 text-sm mt-2">
        CEP: {address.zipCode}
      </Typography>

      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-xl">
        <div className="bg-white p-3 rounded-full shadow-lg flex items-center justify-center">
          <Pencil className="w-5 h-5 text-black" aria-label="Editar endereço" />
        </div>
      </div>
    </div>
  );
}
