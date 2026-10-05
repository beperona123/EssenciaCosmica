"use client";

import React from 'react';
import { AddressData } from '../schemas/profile.schema';
import { Typography } from '@/reusable/ui/typography';
import { Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AddressCardProps {
  address: AddressData;
  onEdit: () => void;
  onDelete?: () => void;
}

export function AddressCard({ address, onEdit, onDelete }: AddressCardProps) {
  return (
    <div
      className={cn(
        "relative flex flex-col p-4 lg:p-6 gap-1 border border-outline bg-transparent rounded-xl group transition-all h-full min-h-[220px]",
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

      <div className="absolute bottom-4 right-4 left-4 flex justify-end gap-3 opacity-100 lg:opacity-0 group-hover:opacity-100 transition-opacity">
        <button 
          onClick={onEdit}
          className="w-12 h-12 rounded-full bg-black/5 flex items-center justify-center transition-colors hover:bg-black/10 cursor-pointer"
          aria-label="Editar endereço"
        >
          <Pencil className="w-5 h-5 text-black/60" />
        </button>

        {!address.isMain && onDelete && (
          <button 
            onClick={onDelete}
            className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center transition-colors hover:bg-red-200 cursor-pointer"
            aria-label="Deletar endereço"
          >
            <Trash2 className="w-5 h-5 text-red-600" />
          </button>
        )}
      </div>
    </div>
  );
}
