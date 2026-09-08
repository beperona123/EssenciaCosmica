"use client";

import React, { useEffect, useState } from 'react';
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
import { getProfileAction, updatePersonalDataAction } from '@/actions/profileActions';

const EMPTY_PROFILE: PersonalInfoData = { firstName: '', lastName: '', cpf: '', phone: '', email: '' };

interface PersonalInfoSectionProps {
  /** Optional override for tests / callers that already hold the data. When
   *  omitted the component loads the signed-in user's real profile. */
  initialData?: PersonalInfoData;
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
    cancelText?: string;
    type?: 'success' | 'error' | 'info';
  }>({ isOpen: false, title: '', message: '', type: 'info' });

  const form = useForm<PersonalInfoData>({
    resolver: zodResolver(personalInfoSchema),
    defaultValues: initialData ?? EMPTY_PROFILE,
  });

  const { reset } = form;
  useEffect(() => {
    if (initialData) return;
    let active = true;
    getProfileAction().then((res) => {
      if (active && 'data' in res) {
        reset({ ...EMPTY_PROFILE, ...res.data });
      }
    });
    return () => { active = false; };
  }, [initialData, reset]);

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
      cancelText: 'Cancelar',
      type: 'info',
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      onConfirm: () =>
        // Feedback only after the real mutation resolves.
        updatePersonalDataAction({
          name: `${data.firstName} ${data.lastName}`,
          phone: data.phone,
          cpf: data.cpf,
        }).then(res => {
          if (res.error) {
            setModalState({
              isOpen: true,
              title: 'Erro',
              message: res.error,
              confirmText: 'OK',
              type: 'error',
              onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
              onCancel: undefined,
            });
          } else {
            if (onSave) onSave(data);
            setEditingFields(new Set());
            setModalState({
              isOpen: true,
              title: 'Dados atualizados',
              message: 'Seus dados foram atualizados com sucesso.',
              confirmText: 'OK',
              type: 'success',
              onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
              onCancel: undefined,
            });
          }
        }),
    });
  };

  const isEditingAny = editingFields.size > 0;

  return (
    <div className="w-full flex flex-col gap-6 lg:max-w-6xl">
      <div className='flex flex-col gap-2'>
        <Typography variant="h3" color="light-bg">Dados pessoais</Typography>
        <Typography variant="body" color="light-bg" className="opacity-80">
          Mantenha seus dados sempre atualizados.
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
                    <FormLabel className="text-secondary">Nome</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input
                          variant="onLightBG"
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
                        <Pencil className="text-secondary w-4 h-4" />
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
                    <FormLabel className="text-secondary">Sobrenome</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input
                          variant="onLightBG"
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
                        <Pencil className="text-secondary w-4 h-4" />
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
                  <FormLabel className="text-secondary">CPF</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <CpfInput
                        className="flex h-10 w-full rounded-md border border-surface-container bg-transparent text-black px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-xs md:text-sm"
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
                      <Pencil className="text-secondary w-4 h-4" />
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
                  <FormLabel className="text-secondary">Telefone</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <PhoneInput
                        className="flex h-10 w-full rounded-md border border-surface-container bg-transparent text-black px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-xs md:text-sm"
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
                      <Pencil className="text-secondary w-4 h-4" />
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
                  <FormLabel className="text-secondary">E-mail</FormLabel>
                  <FormControl>
                    <Input variant="onLightBG" disabled {...field} />
                  </FormControl>
                  <Typography as="span" variant="label" color="light-bg" className="opacity-60 normal-case tracking-normal">
                    Para alterar seu e-mail, entre em contato com o suporte.
                  </Typography>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isEditingAny && (
              <div className="flex justify-start pt-4">
                <Button type="submit" variant="modal" size="modal" isLoading={form.formState.isSubmitting}>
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
        onCancel={modalState.onCancel}
        confirmText={modalState.confirmText}
        cancelText={modalState.cancelText}
        type={modalState.type}
      />
    </div>
  );
}
