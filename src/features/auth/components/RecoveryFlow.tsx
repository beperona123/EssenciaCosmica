"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import { Typography } from '@/components/ui/typography';
import { Input } from '@/components/ui/input';
import { ButtonPrimary } from '@/components/ui/button-primary';
import { Button } from '@/components/ui/button';
import { CodeInput } from '@/components/ui/form-inputs/CodeInput';
import { PasswordInput } from '@/components/ui/form-inputs/PasswordInput';
import { PasswordRequirements } from '@/features/auth/components/PasswordRequirements';
import { resetSchema } from '@/features/auth/schemas/auth.schema';
import { FeedbackModal } from '@/components/ui/FeedbackModal';
import { toast } from 'sonner';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';

export function RecoveryFlow() {
  const [currentStep, setCurrentStep] = useState(0);
  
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
      resolver: zodResolver(z.object({ email: z.string().email('E-mail inválido') }))
    });

    const isLoading = form.formState.isSubmitting;

    const onSubmit = async (data: any) => {
      // Simulando requisição
      await new Promise(r => setTimeout(r, 1000));
      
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
    };

    return (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
          <Typography variant="h3" as="h1" className="mb-2 text-center text-gray-900">Esqueci minha senha</Typography>
          <Typography variant="body" className="mb-6 text-center text-gray-600">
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
          
          <div className="flex justify-start w-full pb-2">
            <a href="/entrar" className="text-md text-primary hover:underline font-label tracking-wide">
              Voltar para o login
            </a>
          </div>

          <Button
            type="submit"
            variant="secondary"
            disabled={isLoading || !form.formState.isValid}
            className="text-lg w-full rounded-full bg-primary/90 hover:bg-primary flex justify-center items-center py-8 text-white mt-4"
          >
            {isLoading ? (
              <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }}>
                <Loader2 className="w-5 h-5" />
              </motion.div>
            ) : 'Enviar código'}
          </Button>
        </form>
      </Form>
    );
  };

  // Step 1: Code Form
  const CodeForm = () => {
    const form = useForm({
      defaultValues: { code: '' },
      resolver: zodResolver(z.object({ code: z.string().length(6, 'Código incompleto') }))
    });

    const isLoading = form.formState.isSubmitting;

    const onSubmit = async (data: any) => {
      await new Promise(r => setTimeout(r, 1000));
      
      // Simular erro se código for "000000"
      if (data.code === '000000') {
        setModalState({
          isOpen: true,
          title: 'Código Inválido',
          type: 'error',
          message: 'O código informado está incorreto.',
          onConfirm: closeModal
        });
        return;
      }

      setModalState({
        isOpen: true,
        title: 'Código Confirmado',
        type: 'success',
        message: 'Código confirmado. Você pode criar uma nova senha.',
        onConfirm: () => {
          closeModal();
          setCurrentStep(2);
        }
      });
    };

    return (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
          <Typography variant="h3" as="h1" className="mb-6 text-center text-gray-900">Confirme seu código</Typography>
          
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

          <div className="flex justify-center w-full py-2">
            <button 
              type="button" 
              onClick={() => toast.success('Novo código enviado com sucesso!')}
              className="text-sm text-primary hover:underline font-label uppercase tracking-wide"
            >
              Não recebeu o código? Enviar novamente
            </button>
          </div>

          <Button
            type="submit"
            variant="secondary"
            disabled={isLoading || !form.formState.isValid}
            className="text-lg w-full rounded-full bg-primary/90 hover:bg-primary flex justify-center items-center py-8 text-white mt-4"
          >
             {isLoading ? (
               <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }}>
                 <Loader2 className="w-5 h-5" />
               </motion.div>
             ) : 'Confirmar código'}
          </Button>
        </form>
      </Form>
    );
  };

  // Step 2: New Password Form
  const PasswordForm = () => {
    const form = useForm({
      defaultValues: { password: '', confirmPassword: '' },
      resolver: zodResolver(resetSchema),
      mode: 'onChange',
    });

    const isLoading = form.formState.isSubmitting;

    const onSubmit = async (data: any) => {
      await new Promise(r => setTimeout(r, 1000));
      
      setModalState({
        isOpen: true,
        title: 'Senha Alterada',
        type: 'success',
        message: 'Parabéns! Sua senha foi alterada com sucesso. Faça login para continuar.',
        confirmText: 'Fazer login',
        onConfirm: () => {
          window.location.href = '/entrar';
        }
      });
    };

    return (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 w-full text-left">
          <Typography variant="h3" as="h1" className="mb-4 text-center text-gray-900">Redefina sua senha</Typography>
          
          <FormField control={form.control} name="password" render={({ field }) => (
            <FormItem>
              <FormLabel>Nova Senha</FormLabel>
              <FormControl>
                <PasswordInput placeholder="Sua senha" disabled={isLoading} {...field} />
              </FormControl>
              <PasswordRequirements password={field.value} />
              <FormMessage />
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
            variant="secondary"
            disabled={isLoading || !form.formState.isValid}
            className="text-lg w-full rounded-full bg-primary/90 hover:bg-primary flex justify-center items-center py-8 text-white mt-6"
          >
            {isLoading ? (
               <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }}>
                 <Loader2 className="w-5 h-5" />
               </motion.div>
             ) : 'Alterar minha senha'}
          </Button>
        </form>
      </Form>
    );
  };

  return (
    <div className="w-full flex flex-col items-center">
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
      />
    </div>
  );
}
