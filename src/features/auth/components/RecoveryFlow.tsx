"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, ArrowLeft } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { CodeInput } from '@/reusable/ui/form-inputs/CodeInput';
import { PasswordInput } from '@/reusable/ui/form-inputs/PasswordInput';
import { PasswordRequirements } from '@/features/auth/components/PasswordRequirements';
import { resetSchema } from '@/features/auth/schemas/auth.schema';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { toast } from 'sonner';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

export function RecoveryFlow() {
  const [currentStep, setCurrentStep] = useState(0);
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');

  // Feedback Modal State
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    title: string;
    message: string | React.ReactNode;
    type: 'success' | 'error' | 'info';
    onConfirm?: () => void;
    confirmText?: string;
  }>({ isOpen: false, title: '', message: '', type: 'info' });

  const closeModal = () => setModalState(prev => ({ ...prev, isOpen: false }));

  // Step 0: E-mail Form
  const EmailForm = () => {
    const form = useForm({
      defaultValues: { email: '' },
      resolver: zodResolver(z.object({ email: z.string().email('E-mail inválido') })),
      mode: 'onSubmit',
    });

    const email = form.watch('email');
    const isLoading = form.formState.isSubmitting;

    const onSubmit = async (data: any) => {
      try {
        const res = await fetch('/api/auth/reset-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: data.email })
        });
        
        if (!res.ok) {
          const err = await res.json();
          setModalState({
            isOpen: true,
            title: 'Erro',
            type: 'error',
            message: err.error || 'Erro ao solicitar código.',
            onConfirm: closeModal
          });
          return;
        }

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
      } catch (error) {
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
  };

  // Step 1: Code Form
  const CodeForm = () => {
    const form = useForm({
      defaultValues: { code: '' },
      resolver: zodResolver(z.object({ code: z.string().length(6, 'Código incompleto') })),
      mode: 'onSubmit'
    });

    const code = form.watch('code');
    const isLoading = form.formState.isSubmitting;

    const onSubmit = async (data: any) => {
      try {
        const res = await fetch('/api/auth/reset-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, code: data.code })
        });
        
        if (!res.ok) {
          const err = await res.json();
          setModalState({
            isOpen: true,
            title: 'Código Inválido',
            type: 'error',
            message: err.error || 'O código informado está incorreto ou expirado.',
            onConfirm: closeModal
          });
          return;
        }

        const dataRes = await res.json();
        setResetToken(dataRes.resetToken);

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
      } catch (e) {
        toast.error('Ocorreu um erro inesperado.');
      }
    };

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
              onClick={async () => {
                const res = await fetch('/api/auth/reset-otp', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ email })
                });
                if (!res.ok) {
                  const err = await res.json();
                  setModalState({
                    isOpen: true,
                    title: 'Erro',
                    type: 'error',
                    message: err.error || 'Não foi possível reenviar o código.',
                    onConfirm: closeModal
                  });
                } else {
                  toast.success('Novo código enviado com sucesso!');
                }
              }}>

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
      </Form >
    );
  };

  // Step 2: New Password Form
  const PasswordForm = () => {
    const form = useForm({
      defaultValues: { password: '', confirmPassword: '' },
      resolver: zodResolver(resetSchema),
      mode: 'onSubmit',
    });

    const { password, confirmPassword } = form.watch();
    const hasAnyValue = (password && password.length > 0) || (confirmPassword && confirmPassword.length > 0);

    const isLoading = form.formState.isSubmitting;

    const onSubmit = async (data: any) => {
      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: data.password, resetToken })
        });
        
        if (!res.ok) {
          const err = await res.json();
          toast.error(err.error || 'Erro ao alterar a senha.');
          return;
        }

        setModalState({
          isOpen: true,
          title: 'Senha Alterada',
          type: 'success',
          message: 'Parabéns! Sua senha foi alterada com sucesso. Faça login para continuar.',
          confirmText: 'Fazer login',
          onConfirm: () => {
            window.location.href = '/login';
          }
        });
      } catch (e) {
        toast.error('Erro de conexão.');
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
  };

  return (
    <div className="w-full flex flex-col items-center relative">
      {currentStep > 0 && (
        <button
          type="button"
          onClick={() => setCurrentStep(prev => prev - 1)}
          aria-label="Voltar"
          className="absolute top-0 left-0 p-2 text-gray-200 hover:text-white transition-colors cursor-pointer z-10"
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
          {currentStep === 0 && <EmailForm />}
          {currentStep === 1 && <CodeForm />}
          {currentStep === 2 && <PasswordForm />}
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
