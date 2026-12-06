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

/**
 * A saved address; the whole card opens it for editing (`profile-field-edit-state`
 * D5). The edit button's `::after` stretches over the card, so a click anywhere
 * lands on a real button, and delete sits above that layer. A button can't hold
 * another button, so the card itself isn't one.
 */
export function AddressCard({ address, onEdit, onDelete }: AddressCardProps) {
  return (
    <div
      data-testid={`address-card-${address.id}`}
      className={cn(
        "relative flex flex-col p-4 lg:p-6 gap-1 border border-outline bg-transparent rounded-xl group transition-all h-full min-h-[220px] cursor-pointer",
        "hover:bg-black/5 focus-within:bg-black/5"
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

      <div className="mt-auto pt-3 flex justify-end gap-3">
        <button
          type="button"
          onClick={onEdit}
          className={cn(
            "rounded-full cursor-pointer focus-visible:outline-none",
            "after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-secondary"
          )}
          aria-label={`Editar endereço ${address.street}, ${address.number}`}
        >
          <span
            data-testid={`address-card-${address.id}-pencil`}
            className="w-12 h-12 rounded-full bg-black/5 flex items-center justify-center transition-opacity opacity-35 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
          >
            <Pencil aria-hidden="true" className="w-5 h-5 text-umber/70" />
          </span>
        </button>

        {!address.isMain && onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="relative z-10 w-12 h-12 rounded-full bg-red-100 flex items-center justify-center transition-colors hover:bg-red-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            aria-label="Excluir endereço"
          >
            <Trash2 aria-hidden="true" className="w-5 h-5 text-red-600" />
          </button>
        )}
      </div>
    </div>
  );
}
