"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { PasswordInput } from '@/reusable/ui/form-inputs/PasswordInput';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { PasswordRequirements } from '@/features/auth/components/PasswordRequirements';
import { resetSchema } from '@/features/auth/schemas/auth.schema';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

export function SecuritySection() {
  const [step, setStep] = useState(0);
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

  const currentPasswordForm = useForm({
    defaultValues: { currentPassword: '' },
    resolver: zodResolver(z.object({ currentPassword: z.string().min(1, 'Senha obrigatória') })),
    mode: 'onChange',
  });

  const newPasswordForm = useForm({
    defaultValues: { password: '', confirmPassword: '' },
    resolver: zodResolver(resetSchema),
    mode: 'onChange',
  });

  const onCurrentPasswordSubmit = (data: any) => {
    // Simula a validação da senha atual
    setStep(2);
  };

  const onNewPasswordSubmit = (data: any) => {
    setModalState({
      isOpen: true,
      title: 'Alterar senha?',
      message: 'Tem certeza que deseja alterar sua senha?',
      confirmText: 'Confirmar',
      cancelText: 'Cancelar',
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      onConfirm: () => {
        setModalState({
          isOpen: true,
          title: 'Senha alterada com sucesso.',
          message: 'Sua senha foi atualizada. Use-a no seu próximo acesso.',
          confirmText: 'OK',
          type: 'success',
          onConfirm: () => {
            setModalState(prev => ({ ...prev, isOpen: false }));
            setStep(0);
            currentPasswordForm.reset();
            newPasswordForm.reset();
          },
          onCancel: undefined,
        });
      },
    });
  };

  return (
    <div className="w-full flex flex-col gap-6 max-w-2xl">
      <div>
        <Typography variant="profileSectionTitle" color="light-bg" className="mb-2">Segurança</Typography>
      </div>

      {step === 0 && (
        <div className="flex flex-col gap-6">
          <div>
            <Typography variant="body" color="light-bg" className="font-medium">
              Deseja redefinir sua senha?
            </Typography>
            <Typography variant="body" color="light-bg" className="opacity-80">
              Preencha os dados abaixo para criar uma nova senha.
            </Typography>
          </div>
          <div className="w-fit">
            <Button onClick={() => setStep(1)} variant="outline">
              Redefinir senha
            </Button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-6">
          <Typography variant="body" color="light-bg" className="opacity-80">
            Digite sua senha atual
          </Typography>
          
          <Form {...currentPasswordForm}>
            <form onSubmit={currentPasswordForm.handleSubmit(onCurrentPasswordSubmit)} className="space-y-6">
              <FormField
                control={currentPasswordForm.control}
                name="currentPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <PasswordInput placeholder="Sua senha atual" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="w-fit">
                <Button type="submit" variant="auth" size="auth" disabled={!currentPasswordForm.formState.isValid}>
                  Continuar
                </Button>
              </div>
            </form>
          </Form>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-6">
          <Typography variant="body" color="light-bg" className="opacity-80">
            Digite sua nova senha
          </Typography>

          <Form {...newPasswordForm}>
            <form onSubmit={newPasswordForm.handleSubmit(onNewPasswordSubmit)} className="space-y-6">
              <FormField
                control={newPasswordForm.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nova Senha</FormLabel>
                    <FormControl>
                      <PasswordInput placeholder="Sua nova senha" {...field} />
                    </FormControl>
                    <PasswordRequirements password={field.value} />
                  </FormItem>
                )}
              />

              <FormField
                control={newPasswordForm.control}
                name="confirmPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Confirme a nova senha</FormLabel>
                    <FormControl>
                      <PasswordInput placeholder="Confirme a nova senha" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="w-fit">
                <Button type="submit" variant="auth" size="auth" disabled={!newPasswordForm.formState.isValid}>
                  Alterar senha
                </Button>
              </div>
            </form>
          </Form>
        </div>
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
