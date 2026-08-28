"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useSearchParams, useRouter } from 'next/navigation';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { Plus, ArrowLeft, Pencil } from 'lucide-react';
import { addressSchema, AddressData } from '../schemas/profile.schema';
import { AddressCard } from './AddressCard';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { AddressForm } from './AddressForm';
import { createAddressAction, updateAddressAction, deleteAddressAction } from '@/actions/addressActions';

interface AddressesSectionProps {
  initialAddresses: AddressData[];
}

type ViewState = 'list' | 'add' | 'edit';

export function AddressesSection({ initialAddresses }: AddressesSectionProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const origin = searchParams.get('origin');
  const [addresses, setAddresses] = useState<AddressData[]>(initialAddresses);
  const [viewState, setViewState] = useState<ViewState>('list');
  const [editingAddress, setEditingAddress] = useState<AddressData | null>(null);
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
    onCancel?: () => void;
    confirmText?: string;
    cancelText?: string;
    type?: 'success' | 'info' | 'error';
  }>({ isOpen: false, title: '', message: '' });

  const [initialFormData, setInitialFormData] = useState<Partial<AddressData>>({});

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
      title: 'Deletar endereço?',
      message: 'Tem certeza que deseja deletar este endereço?',
      confirmText: 'Deletar',
      cancelText: 'Cancelar',
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      onConfirm: async () => {
        setModalState(prev => ({ ...prev, isOpen: false }));
        
        if (!address.id) return;
        const res = await deleteAddressAction(address.id);
        if (res.error) {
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

        setAddresses(addresses.filter(a => a.id !== address.id));
        setModalState({
          isOpen: true,
          title: 'Endereço deletado',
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
      onConfirm: async () => {
        setModalState(prev => ({ ...prev, isOpen: false }));
        
        let res;
        if (isEditing && editingAddress && editingAddress.id) {
          res = await updateAddressAction(editingAddress.id, data as any);
        } else {
          res = await createAddressAction(data as any);
        }

        if (res.error) {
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

        // Atualiza estado local para UI
        if (isEditing && editingAddress) {
          setAddresses(addresses.map(a => a.id === editingAddress.id ? { ...data, id: editingAddress.id } : a));
        } else {
          setAddresses([...addresses, { ...data, id: String(Date.now()) }]);
        }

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

  return (
    <div className="w-full flex flex-col">
      {viewState === 'list' ? (
        <>
          <div>
            <Typography variant="h3" color="light-bg" className="mb-2">Endereços</Typography>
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
            <button onClick={handleBack} className="p-2 -ml-2 hover:bg-black/5 rounded-full transition-colors cursor-pointer" aria-label="Voltar">
              <ArrowLeft className="w-6 h-6 text-black" />
            </button>
            <Typography variant="h3" color="light-bg">
              {viewState === 'add' ? 'Adicionar endereço' : 'Editar endereço'}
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
        type={modalState.type}
      />
    </div>
  );
}
