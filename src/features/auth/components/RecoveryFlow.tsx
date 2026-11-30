"use client";

import Link from 'next/link';
import React, { useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorCode, apiErrorMessage, hasErrorResponse } from '@/lib/httpError';
import { motion, AnimatePresence } from 'framer-motion';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { CodeInput } from '@/reusable/ui/form-inputs/CodeInput';
import { PasswordInput } from '@/reusable/ui/form-inputs/PasswordInput';
import { PasswordRequirements } from '@/features/auth/components/PasswordRequirements';
import { resetSchema } from '@/schemas/auth.schema';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { toast } from 'sonner';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

type ModalState = {
  isOpen: boolean;
  title: string;
  message: string | React.ReactNode;
  type: 'success' | 'error' | 'info';
  onConfirm?: () => void;
  confirmText?: string;
};

/**
 * Props each step form receives. The step components live at module scope so a
 * parent re-render (a `setModalState`) never remounts the active step and drops
 * input focus.
 */
interface RecoveryStepProps {
  email: string;
  resetToken: string;
  setEmail: (v: string) => void;
  setResetToken: (v: string) => void;
  setCurrentStep: React.Dispatch<React.SetStateAction<number>>;
  setModalState: React.Dispatch<React.SetStateAction<ModalState>>;
  closeModal: () => void;
}

// Step 0: E-mail Form
function EmailForm({ setEmail, setCurrentStep, setModalState, closeModal }: RecoveryStepProps) {
  const form = useForm({
    defaultValues: { email: '' },
    resolver: zodResolver(z.object({ email: z.string().email('E-mail inválido') })),
    mode: 'onSubmit',
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (data: { email: string }) => {
    try {
      await axios.post('/api/auth/reset-otp', { email: data.email });

      setEmail(data.email);
      setModalState({
        isOpen: true,
        title: 'Verifique seu e-mail',
        type: 'info',
        message: 'Se este e-mail estiver cadastrado, enviaremos um código para redefinir sua senha.',
        onConfirm: () => {
          closeModal();
          setCurrentStep(1);
        }
      });
    } catch (error: unknown) {
      if (hasErrorResponse(error)) {
        setModalState({
          isOpen: true,
          title: 'Erro',
          type: 'error',
          message: apiErrorMessage(error, 'Erro ao solicitar código.'),
          onConfirm: closeModal
        });
        return;
      }
      toast.error('Ocorreu um erro inesperado.');
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
        <Typography variant="h1" as="h1" color="dark-bg" className="mb-2 text-center ">Esqueci minha senha</Typography>
        <Typography variant="body" color="dark-bg" className=" mb-4 lg:mb-12 text-center ">
          Digite seu e-mail para enviarmos uma confirmação.
        </Typography>

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>E-mail</FormLabel>
              <FormControl>
                <Input placeholder="Seu e-mail" disabled={isLoading} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button
          type="submit"
          variant="auth"
          size="auth"
          isLoading={isLoading}
        >
          Enviar código
        </Button>
      </form>
    </Form>
  );
}

// Step 1: Code Form
function CodeForm({ email, setResetToken, setCurrentStep, setModalState, closeModal }: RecoveryStepProps) {
  const { pending: isResending, run: runResend } = useAsyncGuard();
  const form = useForm({
    defaultValues: { code: '' },
    resolver: zodResolver(z.object({ code: z.string().length(6, 'Código incompleto') })),
    mode: 'onSubmit'
  });

  const code = useWatch({ control: form.control, name: 'code' });
  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (data: { code: string }) => {
    try {
      const res = await axios.post('/api/auth/reset-verify', { email, code: data.code });
      setResetToken(res.data.resetToken);

      setModalState({
        isOpen: true,
        title: 'Código Confirmado',
        type: 'success',
        message: 'Você pode criar uma nova senha.',
        onConfirm: () => {
          closeModal();
          setCurrentStep(2);
        }
      });
    } catch (e: unknown) {
      if (hasErrorResponse(e)) {
        setModalState({
          isOpen: true,
          title: apiErrorCode(e) === 'OTP_EXPIRED' ? 'Código Expirado' : 'Código Inválido',
          type: 'error',
          message: apiErrorMessage(e, 'O código informado está incorreto ou expirado.'),
          onConfirm: closeModal
        });
        return;
      }
      toast.error('Ocorreu um erro inesperado.');
    }
  };

  // Single-fire: one activation sends at most one code.
  const handleResend = () =>
    runResend(async () => {
      try {
        await axios.post('/api/auth/reset-otp', { email });
        toast.success('Novo código enviado com sucesso!');
      } catch (err: unknown) {
        setModalState({
          isOpen: true,
          title: 'Erro',
          type: 'error',
          message: apiErrorMessage(err, 'Não foi possível reenviar o código.'),
          onConfirm: closeModal
        });
      }
    });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full flex flex-col items-center">
        <Typography variant="h1" color="dark-bg" as="h1" className="mb-12 text-center">Confirme seu código</Typography>

        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormControl>
                <CodeInput
                  {...field}
                  onChange={field.onChange}
                  error={!!form.formState.errors.code}
                />
              </FormControl>
              <FormMessage className="text-center" />
            </FormItem>
          )}
        />

        <div className="flex justify-end w-full py-2">
          <button
            type="button"
            onClick={handleResend}
            disabled={isResending}
            className="disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Typography variant="subtleLink">
              Não recebeu o código? Enviar novamente
            </Typography>
          </button>
        </div>

        <Button
          type="submit"
          variant="auth"
          size="auth"
          isLoading={isLoading}
          disabled={!code || code.length !== 6}
        >
          Confirmar código
        </Button>
      </form>
    </Form>
  );
}

// Step 2: New Password Form
function PasswordForm({ resetToken, setModalState }: RecoveryStepProps) {
  const form = useForm({
    defaultValues: { password: '', confirmPassword: '' },
    resolver: zodResolver(resetSchema),
    mode: 'onSubmit',
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (data: z.infer<typeof resetSchema>) => {
    try {
      await axios.post('/api/auth/reset-password', { password: data.password, resetToken });

      setModalState({
        isOpen: true,
        title: 'Senha Alterada',
        type: 'success',
        message: 'Parabéns! Sua senha foi alterada com sucesso. Faça login para continuar.',
        confirmText: 'Fazer login',
        onConfirm: () => {
          // Full reload on purpose: drops the recovery flow's client state before the login form.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.href = '/login';
        }
      });
    } catch (e: unknown) {
      toast.error(apiErrorMessage(e, 'Erro de conexão.'));
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 w-full text-left">
        <Typography variant="h1" as="h1" color="dark-bg" className="mb-4 lg:mb-12 text-center">Redefina sua senha</Typography>

        <FormField control={form.control} name="password" render={({ field }) => (
          <FormItem>
            <FormLabel>Nova Senha</FormLabel>
            <FormControl>
              <PasswordInput placeholder="Sua senha" disabled={isLoading} {...field} />
            </FormControl>
            <PasswordRequirements password={field.value} />
          </FormItem>
        )} />

        <FormField control={form.control} name="confirmPassword" render={({ field }) => (
          <FormItem>
            <FormLabel>Confirme sua nova senha</FormLabel>
            <FormControl>
              <PasswordInput placeholder="Repita a senha" disabled={isLoading} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <Button
          type="submit"
          variant="auth"
          size="auth"
          isLoading={isLoading}
        >
          Alterar minha senha
        </Button>
      </form>
    </Form>
  );
}

export function RecoveryFlow() {
  const [currentStep, setCurrentStep] = useState(0);
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');

  const [modalState, setModalState] = useState<ModalState>({ isOpen: false, title: '', message: '', type: 'info' });

  const closeModal = () => setModalState(prev => ({ ...prev, isOpen: false }));

  const stepProps: RecoveryStepProps = {
    email,
    resetToken,
    setEmail,
    setResetToken,
    setCurrentStep,
    setModalState,
    closeModal,
  };

  return (
    <div className="w-full flex flex-col items-center relative">
      {currentStep === 0 && (
        <Link
          href="/login"
          aria-label="Voltar ao login"
          className="absolute -top-11 lg:top-0 left-0 p-2 text-gray-200 hover:text-white transition-colors cursor-pointer z-10"
        >
          <ArrowLeft className="w-6 h-6" />
        </Link>
      )}
      {currentStep > 0 && (
        <button
          type="button"
          onClick={() => setCurrentStep(prev => prev - 1)}
          aria-label="Voltar"
          className="absolute -top-11 lg:top-0 left-0 p-2 text-gray-200 hover:text-white transition-colors cursor-pointer z-10"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full"
        >
          {currentStep === 0 && <EmailForm {...stepProps} />}
          {currentStep === 1 && <CodeForm {...stepProps} />}
          {currentStep === 2 && <PasswordForm {...stepProps} />}
        </motion.div>
      </AnimatePresence>

      <FeedbackModal
        isOpen={modalState.isOpen}
        onClose={closeModal}
        title={modalState.title}
        message={modalState.message}
        onConfirm={modalState.onConfirm}
        confirmText={modalState.confirmText}
        type={modalState.type}
      />
    </div>
  );
}
