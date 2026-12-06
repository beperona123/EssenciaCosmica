"use client";

import React, { useLayoutEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { PasswordInput } from '@/reusable/ui/form-inputs/PasswordInput';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { PasswordRequirements } from '@/features/auth/components/PasswordRequirements';
import { resetSchema } from '@/schemas/auth.schema';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

import { changePasswordAction, verifyCurrentPasswordAction } from '@/actions/profileActions';

// S3: the profile's inputs read as transparent on the paper, not white boxes.
const FIELD_CLASS = 'bg-transparent backdrop-blur-none';

export function SecuritySection() {
  const [step, setStep] = useState(0);
  const [oldPassword, setOldPassword] = useState('');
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

  const { pending: isVerifying, run: runVerify } = useAsyncGuard();
  const { run: runChange } = useAsyncGuard();

  const resetFlow = React.useCallback(() => {
    setStep(0);
    setOldPassword('');
    currentPasswordForm.reset();
    newPasswordForm.reset();
  }, [currentPasswordForm, newPasswordForm]);

  // S1: the section is a cached route; when the buyer switches to another
  // section it is hidden (effects clean up) and must come back at step 1.
  useLayoutEffect(() => resetFlow, [resetFlow]);

  // S1: check the current password before step 2, so a wrong one stays here.
  const onCurrentPasswordSubmit = (data: { currentPassword: string }) =>
    runVerify(async () => {
      const res = await verifyCurrentPasswordAction(data.currentPassword);
      if ('error' in res) {
        currentPasswordForm.setError('currentPassword', { type: 'server', message: res.error });
        return;
      }
      setOldPassword(data.currentPassword);
      setStep(1);
    });

  const onNewPasswordSubmit = (data: { password: string; confirmPassword: string }) => {
    setModalState({
      isOpen: true,
      title: 'Alterar senha?',
      message: 'Tem certeza que deseja alterar sua senha?',
      confirmText: 'Confirmar',
      cancelText: 'Cancelar',
      destructive: true,
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      // The guard drops a second click of a double-click: the first already
      // changed the password, and resending the old one would report it wrong.
      onConfirm: () => runChange(async () => {
        setModalState(prev => ({ ...prev, isOpen: false }));
        const res = await changePasswordAction(oldPassword, data.password);

        if ('error' in res) {
          setModalState({
            isOpen: true,
            title: 'Erro',
            message: res.error,
            type: 'error',
            confirmText: 'OK',
            onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
          });
        } else {
          setModalState({
            isOpen: true,
            title: 'Senha alterada com sucesso.',
            message: 'Sua senha foi atualizada. Use-a no seu próximo acesso.',
            confirmText: 'OK',
            type: 'success',
            onConfirm: () => {
              setModalState(prev => ({ ...prev, isOpen: false }));
              resetFlow();
            },
            onCancel: undefined,
          });
        }
      }),
    });
  };

  return (
    <div className="w-full flex flex-col gap-2 w-full lg:max-w-6xl">
      <div className='flex flex-col mb-2'>
        <Typography as="h2" variant="h3" color="light-bg">Segurança</Typography>
      </div>

      {step === 0 && (
        <div className="flex flex-col lg:gap-4">
          <Typography variant="h4" color="light-bg" className="font-normal font-body">
            Confirme sua senha atual
          </Typography>

          <Form {...currentPasswordForm}>
            <form onSubmit={currentPasswordForm.handleSubmit(onCurrentPasswordSubmit)} className="space-y-6">
              <FormField
                control={currentPasswordForm.control}
                name="currentPassword"
                render={({ field }) => (
                  <FormItem className="text-umber">
                    <FormLabel className="font-label text-umber">Senha Atual</FormLabel>
                    <FormControl>
                      <PasswordInput variant="editOnLight" className={FIELD_CLASS} placeholder="Sua senha atual" {...field} />
                    </FormControl>
                    <FormMessage className="text-error" />
                  </FormItem>
                )}
              />
              <div className="w-full">
                <Button
                  type="submit"
                  variant="modal"
                  size="modal"
                  disabled={!currentPasswordForm.formState.isValid || isVerifying}
                  isLoading={isVerifying}
                >
                  Verificar Senha
                </Button>
              </div>
            </form>
          </Form>
        </div>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFlow}
              className="p-2 -ml-2 hover:bg-black/5 rounded-full transition-colors cursor-pointer"
              aria-label="Voltar"
            >
              <ArrowLeft className="w-6 h-6 text-black" />
            </button>
            <Typography variant="h4" color="light-bg" className="font-normal font-body">
              Redefina sua Senha
            </Typography>
          </div>

          <Form {...newPasswordForm}>
            <form onSubmit={newPasswordForm.handleSubmit(onNewPasswordSubmit)} className="space-y-6">
              <FormField
                control={newPasswordForm.control}
                name="password"
                render={({ field }) => (
                  <FormItem className="text-umber">
                    <FormLabel className="font-label text-umber">Nova Senha</FormLabel>
                    <FormControl>
                      <PasswordInput variant="editOnLight" className={FIELD_CLASS} placeholder="Sua nova senha" {...field} />
                    </FormControl>
                    <PasswordRequirements variant="onLightBG" password={field.value} />
                  </FormItem>
                )}
              />

              <FormField
                control={newPasswordForm.control}
                name="confirmPassword"
                render={({ field }) => (
                  <FormItem className="text-umber">
                    <FormLabel className="font-label text-umber">Confirme a nova senha</FormLabel>
                    <FormControl>
                      <PasswordInput variant="editOnLight" className={FIELD_CLASS} placeholder="Confirme a nova senha" {...field} />
                    </FormControl>
                    <FormMessage className="text-error" />
                  </FormItem>
                )}
              />

              <div className="w-full">
                <Button type="submit" variant="modal" size="modal" disabled={!newPasswordForm.formState.isValid}>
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
        destructive={modalState.destructive}
        type={modalState.type}
      />
    </div>
  );
}
