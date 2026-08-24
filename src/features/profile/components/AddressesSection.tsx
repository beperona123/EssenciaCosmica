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
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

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
  const [editingFields, setEditingFields] = useState<Set<keyof AddressData>>(new Set());

  const toggleEdit = (field: keyof AddressData) => {
    setEditingFields(prev => {
      const newSet = new Set(prev);
      if (newSet.has(field)) {
        newSet.delete(field);
      } else {
        newSet.add(field);
      }
      return newSet;
    });
  };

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

  const form = useForm<AddressData>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      zipCode: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
      isMain: false,
    },
  });

  const handleAddClick = () => {
    form.reset({
      zipCode: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
      isMain: addresses.length === 0, // Primeiro endereço deve ser principal
    });
    setEditingFields(new Set());
    setViewState('add');
  };

  const handleEditClick = (address: AddressData) => {
    form.reset(address);
    setEditingAddress(address);
    setEditingFields(new Set());
    setViewState('edit');
  };

  const handleBack = () => {
    setViewState('list');
    setEditingAddress(null);
    setEditingFields(new Set());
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
      onConfirm: () => {
        // Atualiza estado local (simulação)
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
            setEditingFields(new Set());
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

  if (viewState === 'list') {
    return (
      <div className="w-full flex flex-col gap-6">
        <div>
          <Typography variant="h2" color="light-bg" className="font-body mb-2">Endereços</Typography>
          <Typography variant="body" color="light-bg" className="opacity-80">
            Gerencie seus locais de entrega.
          </Typography>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
          {addresses.map(address => (
            <AddressCard
              key={address.id}
              address={address}
              onEdit={() => handleEditClick(address)}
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
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-6 lg:max-w-6xl">
      <div>
        <div className="gap-3 flex flex-row justify-start items-center mb-2">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Voltar"
            className={`${viewState === 'add' ? 'hidden' : 'block'} text-gray-800 hover:text-black transition-colors cursor-pointer z-10`}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <Typography variant="h2" color="light-bg" className="font-body">
            {viewState === 'add' ? 'Adicionar endereço' : 'Editar endereço'}
          </Typography>
        </div>

        {form.watch('isMain') && viewState === 'edit' && (
          <Typography variant="body" color="light-bg" className="text-secondary-container lg:mt-10 font-medium">
            Endereço principal
          </Typography>
        )}
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <FormField
            control={form.control}
            name="zipCode"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-secondary">CEP</FormLabel>
                <div className="relative">
                  <FormControl>
                    <CepInput className="flex h-10 w-full rounded-md border border-surface-container bg-transparent text-black px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-xs md:text-sm" placeholder="CEP" disabled={viewState === 'edit' && !editingFields.has('zipCode')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('zipCode')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="street"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-secondary">Rua / Avenida / Travessa</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input variant="onLightBG" placeholder="Sua rua" disabled={viewState === 'edit' && !editingFields.has('street')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('street')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField
              control={form.control}
              name="number"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-secondary">Número</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input variant="onLightBG" placeholder="Número" disabled={viewState === 'edit' && !editingFields.has('number')} {...field} />
                    </FormControl>
                    {viewState === 'edit' && (
                      <button
                        type="button"
                        aria-label="Editar campo"
                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                        onClick={() => toggleEdit('number')}
                      >
                        <Pencil className="text-secondary w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="complement"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-secondary">Complemento (opcional)</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input variant="onLightBG" placeholder="Apto, Bloco..." disabled={viewState === 'edit' && !editingFields.has('complement')} {...field} />
                    </FormControl>
                    {viewState === 'edit' && (
                      <button
                        type="button"
                        aria-label="Editar campo"
                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                        onClick={() => toggleEdit('complement')}
                      >
                        <Pencil className="text-secondary w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="neighborhood"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-secondary">Bairro</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input variant="onLightBG" placeholder="Bairro" disabled={viewState === 'edit' && !editingFields.has('neighborhood')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('neighborhood')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField
              control={form.control}
              name="city"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-secondary">Cidade</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input variant="onLightBG" placeholder="Cidade" disabled={viewState === 'edit' && !editingFields.has('city')} {...field} />
                    </FormControl>
                    {viewState === 'edit' && (
                      <button
                        type="button"
                        aria-label="Editar campo"
                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                        onClick={() => toggleEdit('city')}
                      >
                        <Pencil className="text-secondary w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="state"
              render={({ field }) => (
                <FormItem className="text-secondary">
                  <FormLabel>Estado</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input variant="onLightBG" placeholder="Estado" maxLength={2} disabled={viewState === 'edit' && !editingFields.has('state')} {...field} />
                    </FormControl>
                    {viewState === 'edit' && (
                      <button
                        type="button"
                        aria-label="Editar campo"
                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                        onClick={() => toggleEdit('state')}
                      >
                        <Pencil className="text-secondary w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {(viewState === 'add' || editingFields.size > 0) && (
            <div className="flex gap-4 pt-4">
              <Button type="submit" variant="modal" size="modal">
                {viewState === 'add' ? 'Adicionar endereço' : 'Salvar endereço'}
              </Button>
            </div>
          )}
        </form>
      </Form>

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
