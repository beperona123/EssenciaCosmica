"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { CpfInput } from '@/reusable/ui/form-inputs/CpfInput';
import { PhoneInput } from '@/reusable/ui/form-inputs/PhoneInput';
import { Pencil } from 'lucide-react';
import { personalInfoSchema, PersonalInfoData } from '../schemas/profile.schema';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

interface PersonalInfoSectionProps {
  initialData: PersonalInfoData;
  onSave?: (data: PersonalInfoData) => void;
}

export function PersonalInfoSection({ initialData, onSave }: PersonalInfoSectionProps) {
  const [editingFields, setEditingFields] = useState<Set<keyof PersonalInfoData>>(new Set());
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
    onCancel?: () => void;
    confirmText?: string;
  }>({ isOpen: false, title: '', message: '' });

  const form = useForm<PersonalInfoData>({
    resolver: zodResolver(personalInfoSchema),
    defaultValues: initialData,
  });

  const toggleEdit = (field: keyof PersonalInfoData) => {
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

  const onSubmit = (data: PersonalInfoData) => {
    setModalState({
      isOpen: true,
      title: 'Salvar alterações?',
      message: 'Tem certeza que deseja salvar as alterações feitas nos seus dados?',
      confirmText: 'Confirmar',
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      onConfirm: () => {
        if (onSave) onSave(data);
        setEditingFields(new Set());
        setModalState({
          isOpen: true,
          title: 'Dados atualizados',
          message: 'Seus dados foram atualizados com sucesso.',
          confirmText: 'OK',
          onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
        });
      },
    });
  };

  const isEditingAny = editingFields.size > 0;

  return (
    <div className="w-full flex flex-col gap-6 max-w-2xl">
      <div>
        <Typography variant="profileSectionTitle" color="light-bg" className="mb-2">Dados pessoais</Typography>
        <Typography variant="body" color="light-bg" className="opacity-80">
          Gerencie suas informações pessoais e mantenha seus dados atualizados.
        </Typography>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        disabled={!editingFields.has('firstName')}
                        {...field}
                      />
                    </FormControl>
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('firstName')}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Sobrenome</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        disabled={!editingFields.has('lastName')}
                        {...field}
                      />
                    </FormControl>
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('lastName')}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="cpf"
            render={({ field }) => (
              <FormItem>
                <FormLabel>CPF</FormLabel>
                <div className="relative">
                  <FormControl>
                    <CpfInput
                      disabled={!editingFields.has('cpf')}
                      {...field}
                    />
                  </FormControl>
                  <button
                    type="button"
                    aria-label="Editar campo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                    onClick={() => toggleEdit('cpf')}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Telefone</FormLabel>
                <div className="relative">
                  <FormControl>
                    <PhoneInput
                      disabled={!editingFields.has('phone')}
                      {...field}
                    />
                  </FormControl>
                  <button
                    type="button"
                    aria-label="Editar campo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                    onClick={() => toggleEdit('phone')}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>E-mail</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input
                      disabled={!editingFields.has('email')}
                      {...field}
                    />
                  </FormControl>
                  <button
                    type="button"
                    aria-label="Editar campo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                    onClick={() => toggleEdit('email')}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          {isEditingAny && (
            <div className="flex justify-end pt-4">
              <Button type="submit" variant="auth" size="auth">
                Salvar alterações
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
        confirmText={modalState.confirmText}
        // TODO: The FeedbackModal needs to be updated to support onCancel, as per the task list.
        // We will update it in the next step.
      />
    </div>
  );
}
