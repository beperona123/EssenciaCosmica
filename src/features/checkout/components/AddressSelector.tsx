import React, { useState } from 'react';
import { AddressData } from '@/features/profile/schemas/profile.schema';
import { AddressCard } from '@/features/profile/components/AddressCard';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { AddressForm } from '@/features/profile/components/AddressForm';
import { Typography } from '@/reusable/ui/typography';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';
import { useCartStore } from '@/store/useCartStore';
import { useEffect } from 'react';

const initialAddressesMock: AddressData[] = [
  {
    id: '1',
    zipCode: '12345-678',
    street: 'Rua das Flores',
    number: '123',
    complement: 'Apto 45',
    neighborhood: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  },
  {
    id: '2',
    zipCode: '98765-432',
    street: 'Avenida das Árvores',
    number: '456',
    neighborhood: 'Jardins',
    city: 'São Paulo',
    state: 'SP',
    isMain: false,
  }
];

interface AddressSelectorProps {
  onAddressSelected?: (address: AddressData | null) => void;
}

export function AddressSelector({ onAddressSelected }: AddressSelectorProps) {
  const [addresses, setAddresses] = useState<AddressData[]>(initialAddressesMock);
  const [selectedId, setSelectedId] = useState<string>(
    initialAddressesMock.find(a => a.isMain)?.id || initialAddressesMock[0]?.id || ''
  );
  const [modalState, setModalState] = useState<{ isOpen: boolean; mode: 'add' | 'edit'; address?: AddressData }>({
    isOpen: false,
    mode: 'add'
  });

  const selectedAddress = addresses.find(a => a.id === selectedId);
  const { setCheckoutShippingCost } = useCartStore();

  useEffect(() => {
    if (selectedAddress) {
      setCheckoutShippingCost(15.90);
    } else {
      setCheckoutShippingCost(null);
    }
  }, [selectedAddress, setCheckoutShippingCost]);

  const handleSelect = (value: string) => {
    if (value === 'add_new') {
      setModalState({ isOpen: true, mode: 'add' });
      return;
    }
    setSelectedId(value);
    const address = addresses.find(a => a.id === value) || null;
    if (onAddressSelected) {
      onAddressSelected(address);
    }
  };

  const handleAddressAddedOrEdited = (address: AddressData) => {
    if (modalState.mode === 'add') {
      setAddresses([...addresses, address]);
    } else {
      setAddresses(addresses.map(a => (a.id === address.id ? address : a)));
    }
    setSelectedId(address.id || '');
    if (onAddressSelected) {
      onAddressSelected(address);
    }
  };

  // Simulação de cálculo de frete
  const shippingCost = selectedAddress ? "R$ 15,90" : "--";
  const shippingDays = selectedAddress ? "3 dias" : "--";

  return (
    <div className="flex flex-col gap-4">
      <Select value={selectedId} onValueChange={handleSelect}>
        <SelectTrigger className="w-full bg-surface border-outline focus:ring-1 focus:ring-black/20 hover:bg-black/5 transition-colors h-auto min-h-10 py-2 [&>span]:line-clamp-none">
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
        <div className="flex flex-col lg:grid lg:grid-cols-[1fr_200px] lg:gap-4 items-stretch border border-outline lg:border-none rounded-[var(--radius)] overflow-hidden lg:overflow-visible bg-surface lg:bg-transparent">
          <div className="lg:contents [&>div]:border-none lg:[&>div]:border-solid [&>div]:border-outline [&>div]:rounded-none lg:[&>div]:rounded-xl">
            <AddressCard
              address={selectedAddress}
              onEdit={() => setModalState({ isOpen: true, mode: 'edit', address: selectedAddress })}
            />
          </div>
          <div className="border-t border-outline lg:border lg:rounded-[var(--radius)] p-4 lg:p-6 flex flex-col justify-between bg-surface gap-1 lg:gap-0">
            <Typography variant="label" className="opacity-70 text-left lg:text-right w-full block">Frete</Typography>
            <Typography variant="body" className="text-left lg:text-right w-full block my-auto text-xl font-bold">
              {shippingCost}
            </Typography>
            <Typography variant="label" className="opacity-70 text-left lg:text-right w-full block">
              Entrega em {shippingDays}
            </Typography>
          </div>
        </div>
      )}

      <FeedbackModal
        isOpen={modalState.isOpen}
        onClose={() => setModalState({ ...modalState, isOpen: false })}
        title={modalState.mode === 'add' ? "Adicionar endereço" : "Editar endereço"}
        type="custom"
        hideCloseButton={false}
        className="w-full"
      >
        <AddressForm
          viewState={modalState.mode}
          initialData={modalState.address}
          onSubmit={(data) => {
            const newAddress = { ...data, id: modalState.mode === 'edit' ? modalState.address?.id || String(Date.now()) : String(Date.now()) };
            handleAddressAddedOrEdited(newAddress);
            setModalState({ ...modalState, isOpen: false });
          }}
          submitText={modalState.mode === 'add' ? "Adicionar endereço" : "Salvar endereço"}
        />
      </FeedbackModal>
    </div>
  );
}
