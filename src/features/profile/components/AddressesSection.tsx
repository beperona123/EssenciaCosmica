"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { Plus } from 'lucide-react';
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
    setViewState('add');
  };

  const handleEditClick = (address: AddressData) => {
    form.reset(address);
    setEditingAddress(address);
    setViewState('edit');
  };

  const handleBack = () => {
    setViewState('list');
    setEditingAddress(null);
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
            handleBack();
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
          <Typography variant="profileSectionTitle" color="light-bg" className="mb-2">Endereços</Typography>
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
    <div className="w-full flex flex-col gap-6 max-w-2xl">
      <div>
        <Typography variant="profileSectionTitle" color="light-bg" className="mb-2">
          {viewState === 'add' ? 'Adicionar endereço' : 'Editar endereço'}
        </Typography>
        {form.watch('isMain') && viewState === 'edit' && (
          <Typography variant="body" color="light-bg" className="text-secondary-container mt-1 font-medium">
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
                <FormLabel>CEP</FormLabel>
                <FormControl>
                  <CepInput placeholder="CEP" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="street"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Rua / Avenida / Travessa</FormLabel>
                <FormControl>
                  <Input placeholder="Sua rua" {...field} />
                </FormControl>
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
                  <FormLabel>Número</FormLabel>
                  <FormControl>
                    <Input placeholder="Número" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="complement"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Complemento (opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="Apto, Bloco..." {...field} />
                  </FormControl>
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
                <FormLabel>Bairro</FormLabel>
                <FormControl>
                  <Input placeholder="Bairro" {...field} />
                </FormControl>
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
                  <FormLabel>Cidade</FormLabel>
                  <FormControl>
                    <Input placeholder="Cidade" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="state"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Estado</FormLabel>
                  <FormControl>
                    <Input placeholder="Estado" maxLength={2} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="flex gap-4 pt-4">
            <Button type="button" variant="outline" size="auth" onClick={handleBack}>
              Voltar
            </Button>
            <Button type="submit" variant="auth" size="auth">
              {viewState === 'add' ? 'Adicionar endereço' : 'Salvar endereço'}
            </Button>
          </div>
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
