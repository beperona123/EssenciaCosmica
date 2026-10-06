'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { AddressData } from '@/features/profile/schemas/profile.schema';
import { AddressCard } from '@/features/profile/components/AddressCard';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { EditingGuardProvider, useEditingGuard } from '@/reusable/ui/EditableSection';
import { AddressForm } from '@/features/profile/components/AddressForm';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@/reusable/ui/select';
import { useCartStore } from '@/store/useCartStore';
import { getUserAddressesAction, createAddressAction, updateAddressAction } from '@/actions/addressActions';
import { appToast } from '@/lib/toast';

interface AddressRow {
  id: string;
  cep: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  isMain: boolean;
}

/** UI form shape (`AddressData`: zipCode/neighborhood) → `AddressService`'s real DTO (cep/district). */
function toCreateAddressDTO(data: AddressData) {
  return {
    cep: data.zipCode,
    street: data.street,
    number: data.number,
    complement: data.complement,
    district: data.neighborhood,
    city: data.city,
    state: data.state,
    isMain: data.isMain,
  };
}

/** A real `Address` row → the UI form shape. */
function fromAddressRow(row: AddressRow): AddressData {
  return {
    id: row.id,
    zipCode: row.cep,
    street: row.street,
    number: row.number,
    complement: row.complement ?? '',
    neighborhood: row.district,
    city: row.city,
    state: row.state,
    isMain: row.isMain,
  };
}

interface AddressSelectorProps {
  onAddressSelected?: (address: AddressData | null) => void;
}

/**
 * Real address picker for checkout: lists the buyer's own `Address` rows
 * (`AddressService`, via the existing `addressActions` server actions — the
 * same backend `src/features/profile` uses) and writes the chosen id to
 * `useCartStore().selectedAddressId`, so `OrderSummary` can send a real,
 * buyer-owned `addressId` to `POST /api/orders/quote` and `POST /api/orders`.
 */
/**
 * The address modal: its ✕, backdrop and Escape go through the unsaved-changes
 * guard, so closing it over a changed form asks first, as Cancelar does
 * (`profile-field-edit-state`). Must render inside `EditingGuardProvider`.
 */
function GuardedModal(props: React.ComponentProps<typeof FeedbackModal>) {
  const guard = useEditingGuard();
  return <FeedbackModal {...props} onClose={() => guard(props.onClose)} />;
}

export function AddressSelector({ onAddressSelected }: AddressSelectorProps) {
  const [addresses, setAddresses] = useState<AddressData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [modalState, setModalState] = useState<{ isOpen: boolean; mode: 'add' | 'edit'; address?: AddressData }>({
    isOpen: false,
    mode: 'add',
  });

  const { setSelectedAddressId } = useCartStore();

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const res = await getUserAddressesAction();
      if (res && 'error' in res && res.error) {
        setLoadError(true);
        return;
      }
      const rows = ((res as { data?: AddressRow[] }).data ?? []).map(fromAddressRow);
      setAddresses(rows);
      setSelectedId((current) => {
        if (current && rows.some((a) => a.id === current)) return current;
        return rows.find((a) => a.isMain)?.id ?? rows[0]?.id ?? '';
      });
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use; `load` only ever
    // calls its own setters.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const selectedAddress = addresses.find((a) => a.id === selectedId) ?? null;

  useEffect(() => {
    setSelectedAddressId(selectedAddress?.id ?? null);
    onAddressSelected?.(selectedAddress);
    // Only the selected address's identity should re-trigger this; the
    // setters are stable store actions and onAddressSelected is optional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddress?.id]);

  const handleSelect = (value: string) => {
    if (value === 'add_new') {
      setModalState({ isOpen: true, mode: 'add' });
      return;
    }
    setSelectedId(value);
  };

  const handleSubmit = async (data: AddressData) => {
    const editingId = modalState.mode === 'edit' ? modalState.address?.id : undefined;
    const res = editingId
      ? await updateAddressAction(editingId, toCreateAddressDTO(data))
      : await createAddressAction(toCreateAddressDTO(data));

    if ('error' in res && res.error) {
      appToast.error(res.error);
      return;
    }
    setModalState({ isOpen: false, mode: 'add' });
    await load();
  };

  if (isLoading) {
    return <div className="h-24 rounded-[var(--radius)] bg-transparent border border-outline animate-pulse" />;
  }

  if (loadError) {
    return (
      <div className="flex flex-col gap-4 border border-outline rounded-[var(--radius)] p-4 bg-transparent">
        <Typography variant="body" color="light-bg">
          Não foi possível carregar seus endereços.
        </Typography>
        <Button variant="outline" onClick={() => load()} className="self-start">
          Tentar novamente
        </Button>
      </div>
    );
  }

  if (addresses.length === 0) {
    return (
      <div className="flex flex-col gap-4 border border-outline rounded-[var(--radius)] p-4 bg-transparent">
        <Typography variant="body" color="light-bg">
          Você ainda não tem um endereço cadastrado.
        </Typography>
        <Button onClick={() => setModalState({ isOpen: true, mode: 'add' })} className="self-start">
          Adicionar endereço
        </Button>
        <FeedbackModal
          isOpen={modalState.isOpen}
          onClose={() => setModalState({ isOpen: false, mode: 'add' })}
          title="Adicionar endereço"
          type="custom"
          hideCloseButton={false}
          className="w-full"
        >
          <AddressForm
            viewState="add"
            onSubmit={handleSubmit}
            submitText="Adicionar endereço"
            onCancel={() => setModalState({ isOpen: false, mode: 'add' })}
          />
        </FeedbackModal>
      </div>
    );
  }

  return (
    <EditingGuardProvider>
      <div className="flex flex-col gap-4">
        <Select value={selectedId} onValueChange={handleSelect}>
          {/* Same look as the profile's "Adicionar endereço" tile (AddressesSection). */}
          <SelectTrigger className="w-full bg-transparent border border-dashed border-black/30 rounded-xl hover:bg-black/5 hover:border-black/50 focus:ring-1 focus:ring-black/20 transition-all cursor-pointer h-auto min-h-12 py-3 px-4 [&>span]:line-clamp-none">
            <span className="text-black/80 text-left whitespace-normal break-words leading-tight w-full">Selecionar outro endereço ou adicionar um novo</span>
          </SelectTrigger>
          <SelectContent className="bg-surface border-outline">
            {addresses.map(addr => (
              <SelectItem key={addr.id} value={addr.id || ''}>
                {addr.street}, {addr.number} {addr.isMain && '- Principal'}
              </SelectItem>
            ))}
            <SelectItem value="add_new" className="text-black font-medium border-t border-outline/50 mt-1 pt-2">
              + Adicionar novo endereço
            </SelectItem>
          </SelectContent>
        </Select>

        {selectedAddress && (
          // Shipping options/price/estimate now live in OrderSummary (it owns
          // the real quote — see `checkout-shipping-quote` design D5); this
          // card only picks the delivery address.
          <AddressCard
            address={selectedAddress}
            onEdit={() => setModalState({ isOpen: true, mode: 'edit', address: selectedAddress })}
          />
        )}

        <GuardedModal
          isOpen={modalState.isOpen}
          onClose={() => setModalState({ ...modalState, isOpen: false })}
          title={modalState.mode === 'add' ? 'Adicionar endereço' : 'Editar endereço'}
          type="custom"
          hideCloseButton={false}
          className="w-full"
        >
          <AddressForm
            viewState={modalState.mode}
            initialData={modalState.address}
            onSubmit={handleSubmit}
            submitText={modalState.mode === 'add' ? 'Adicionar endereço' : 'Salvar endereço'}
            onCancel={() => setModalState({ ...modalState, isOpen: false })}
          />
        </GuardedModal>
      </div>
    </EditingGuardProvider>
  );
}
