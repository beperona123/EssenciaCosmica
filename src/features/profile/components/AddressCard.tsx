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
        "relative flex flex-col p-4 lg:p-6 gap-1 border border-outline bg-surface rounded-xl cursor-pointer group transition-all",
        "hover:bg-black/5"
      )}
    >
      {address.isMain && (
        <div className="absolute top-4 right-4 px-2 py-1 bg-secondary-container/20 rounded-md max-w-[80px] lg:max-w-none text-center flex items-center justify-center">
          <Typography variant="label" color="light-bg" className="text-[10px] break-words whitespace-normal leading-tight">Endereço principal</Typography>
        </div>
      )}

      <div className="flex flex-col gap-0 ">
        <Typography variant="body" color="light-bg" className="font-medium text-lg">
          {address.street}, {address.number}
        </Typography>
        <Typography variant="body" color="light-bg" className="!text-base opacity-80">
          {address.complement && `${address.complement}`}
        </Typography>
      </div>
      <Typography variant="body">
        {address.neighborhood}, {address.city} - {address.state}
      </Typography>

      <Typography variant="body" className="font-medium">
        CEP: {address.zipCode}
      </Typography>

      <div className="absolute bottom-4 right-4">
        <div className="w-12 h-12 rounded-full bg-black/5 flex items-center justify-center transition-colors group-hover:bg-black/10">
          <Pencil className="w-6 h-6 text-black/60" aria-label="Editar endereço" />
        </div>
      </div>
    </div>
  );
}
