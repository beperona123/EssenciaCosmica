"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Typography } from '@/reusable/ui/typography';
import { Plus, ArrowLeft } from 'lucide-react';
import { AddressData } from '../schemas/profile.schema';
import { AddressCard } from './AddressCard';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { AddressForm } from './AddressForm';
import { useEditingGuard } from '@/reusable/ui/EditableSection';
import { getUserAddressesAction, createAddressAction, updateAddressAction, deleteAddressAction } from '@/actions/addressActions';
import type { CreateAddressDTO } from '@/services/address.service';
import { ProfileAddressesSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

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

/** Real `Address` row → the UI form shape (`zipCode`/`neighborhood`). */
function fromRow(row: AddressRow): AddressData {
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

/** UI form shape → `AddressService`'s DTO (`cep`/`district`). */
function toDTO(data: AddressData): CreateAddressDTO {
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

interface AddressesSectionProps {
  /** Optional override for tests; otherwise the real addresses are loaded. */
  initialAddresses?: AddressData[];
}

type ViewState = 'list' | 'add' | 'edit';

export function AddressesSection({ initialAddresses }: AddressesSectionProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const origin = searchParams.get('origin');
  const [addresses, setAddresses] = useState<AddressData[]>(initialAddresses ?? []);
  const [isLoading, setIsLoading] = useState(!initialAddresses);
  const [viewState, setViewState] = useState<ViewState>('list');
  const guard = useEditingGuard();
  const [editingAddress, setEditingAddress] = useState<AddressData | null>(null);
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm?: () => void | Promise<unknown>;
    onCancel?: () => void;
    confirmText?: string;
    cancelText?: string;
    destructive?: boolean;
    type?: 'success' | 'info' | 'error';
  }>({ isOpen: false, title: '', message: '' });

  const [initialFormData, setInitialFormData] = useState<Partial<AddressData>>({});

  const load = useCallback(async () => {
    const res = await getUserAddressesAction();
    const rows = ((res as { data?: AddressRow[] }).data ?? []).map(fromRow);
    setAddresses(rows);
  }, []);

  useEffect(() => {
    if (initialAddresses) return;
    let active = true;
    void getUserAddressesAction()
      .then((res) => {
        if (!active) return;
        const rows = ((res as { data?: AddressRow[] }).data ?? []).map(fromRow);
        setAddresses(rows);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialAddresses]);

  const handleAddClick = () => {
    setInitialFormData({
      zipCode: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
      isMain: addresses.length === 0, // Primeiro endereço deve ser principal
    });
    setViewState('add');
  };

  const handleEditClick = (address: AddressData) => {
    setInitialFormData(address);
    setEditingAddress(address);
    setViewState('edit');
  };

  const handleBack = () => {
    setViewState('list');
    setEditingAddress(null);
  };

  const handleDeleteClick = (address: AddressData) => {
    setModalState({
      isOpen: true,
      title: 'Excluir endereço?',
      message: 'Tem certeza que deseja excluir este endereço?',
      confirmText: 'Deletar',
      cancelText: 'Cancelar',
      destructive: true,
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      // The dialog stays open and busy until the delete resolves (FeedbackModal
      // disables both buttons while this promise is pending).
      onConfirm: async () => {
        if (!address.id) {
          setModalState(prev => ({ ...prev, isOpen: false }));
          return;
        }
        const res = await deleteAddressAction(address.id);
        if ('error' in res) {
          setModalState({
            isOpen: true,
            title: 'Erro',
            message: res.error,
            type: 'error',
            confirmText: 'OK',
            onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
            onCancel: undefined,
          });
          return;
        }

        await load();
        setModalState({
          isOpen: true,
          title: 'Endereço excluído',
          message: 'Endereço removido com sucesso.',
          type: 'success',
          confirmText: 'OK',
          onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
          onCancel: undefined,
        });
      }
    });
  };

  const onSubmit = (data: AddressData) => {
    const isEditing = viewState === 'edit';

    setModalState({
      isOpen: true,
      title: isEditing ? 'Salvar endereço?' : 'Adicionar endereço?',
      message: isEditing
        ? 'Tem certeza que deseja salvar as alterações deste endereço?'
        : 'Tem certeza que deseja adicionar este endereço?',
      confirmText: 'Confirmar',
      cancelText: 'Cancelar',
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      // Feedback only after the real mutation resolves: returning the promise
      // keeps this dialog open with its buttons busy (FeedbackModal), so a slow
      // save never leaves the buyer with nothing on screen, and a double click
      // can't fire a second save.
      onConfirm: async () => {
        const res = (isEditing && editingAddress?.id)
          ? await updateAddressAction(editingAddress.id, toDTO(data))
          : await createAddressAction(toDTO(data));

        if ('error' in res && res.error) {
          setModalState({
            isOpen: true,
            title: 'Erro',
            message: res.error,
            type: 'error',
            confirmText: 'OK',
            onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
            onCancel: undefined,
          });
          return;
        }

        // Re-read from the backend so every row carries its real server id.
        await load();

        setModalState({
          isOpen: true,
          title: 'Sucesso',
          message: isEditing ? 'Endereço atualizado com sucesso.' : 'Endereço adicionado com sucesso.',
          type: 'success',
          confirmText: 'OK',
          onConfirm: () => {
            setModalState(prev => ({ ...prev, isOpen: false }));
            handleBack();
            if (origin === 'cart') {
              router.push('/carrinho');
            }
          },
          onCancel: undefined,
        });
      },
    });
  };

  if (isLoading) {
    return <ProfileAddressesSkeleton />;
  }

  return (
    <div className="w-full flex flex-col">
      {viewState === 'list' ? (
        <>
          <div>
            <Typography as="h2" variant="h3" color="light-bg" className="mb-2">Endereços</Typography>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
            {addresses.map(address => (
              <AddressCard
                key={address.id}
                address={address}
                onEdit={() => handleEditClick(address)}
                onDelete={() => handleDeleteClick(address)}
              />
            ))}

            {addresses.length < 6 && (
              <button
                onClick={handleAddClick}
                className="flex flex-col items-center justify-center gap-4 min-h-[200px] border border-dashed border-black/30 rounded-xl hover:bg-black/5 hover:border-black/50 transition-all cursor-pointer"
              >
                <div className="w-12 h-12 rounded-full bg-black/5 flex items-center justify-center">
                  <Plus className="w-6 h-6 text-black/60" />
                </div>
                <Typography variant="body" color="light-bg" className="font-medium text-black/60">
                  Adicionar endereço
                </Typography>
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-4 mb-6">
            <button onClick={() => guard(handleBack)} className="p-2 -ml-2 hover:bg-black/5 rounded-full transition-colors cursor-pointer" aria-label="Voltar">
              <ArrowLeft className="w-6 h-6 text-black" />
            </button>
            <Typography as="h2" variant="h3" color="light-bg">
              {viewState === 'add' ? 'Adicionar endereço' : 'Editando endereço'}
            </Typography>
          </div>

          <div className="w-full text-left text-on-surface max-w-2xl">
            {initialFormData.isMain && viewState === 'edit' && (
              <Typography variant="body" color="light-bg" className="font-medium mb-4">
                Endereço principal
              </Typography>
            )}
            {!initialFormData.isMain && viewState === 'edit' && (
              <Typography variant="body" color="light-bg" className="font-medium mb-4">
                Endereço #{addresses.findIndex(a => a.id === editingAddress?.id) + 1}
              </Typography>
            )}

            <AddressForm
              key={viewState === 'add' ? 'add' : editingAddress?.id}
              initialData={initialFormData}
              onSubmit={onSubmit}
              viewState={viewState as 'add' | 'edit'}
              submitText={viewState === 'add' ? "Adicionar endereço" : "Salvar endereço"}
              onCancel={handleBack}
            />
          </div>
        </>
      )}

      <FeedbackModal
        isOpen={modalState.isOpen}
        onClose={() => setModalState(prev => ({ ...prev, isOpen: false }))}
        title={modalState.title}
        message={modalState.message}
        onConfirm={modalState.onConfirm}
        onCancel={modalState.onCancel}
        confirmText={modalState.confirmText}
        cancelText={modalState.cancelText}
        destructive={modalState.destructive}
        type={modalState.type}
      />
    </div>
  );
}
