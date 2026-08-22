"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { TransitionLink } from '@/reusable/ui/TransitionLink';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';
import { Input } from '@/reusable/ui/input';
import { PasswordInput } from '@/reusable/ui/form-inputs/PasswordInput';
import { Button } from '@/reusable/ui/button';
import { loginSchema } from '@/features/auth/schemas/auth.schema';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { Typography } from '@/reusable/ui/typography';

interface LoginFormProps {
  onSuccess?: () => void;
  onError?: () => void;
}

export function LoginForm({ onSuccess, onError }: LoginFormProps) {
  const { login } = useAuth();
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'error';
    onConfirm?: () => void;
  }>({ isOpen: false, title: '', message: '', type: 'error' });

  const closeModal = () => setModalState(prev => ({ ...prev, isOpen: false }));

  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    mode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (values: z.infer<typeof loginSchema>) => {
    try {
      await login(values.email, values.password);
      if (onSuccess) onSuccess();

      setModalState({
        isOpen: true,
        type: 'success',
        title: 'Sucesso',
        message: 'Login realizado com sucesso.',
        onConfirm: () => {
          closeModal();
          window.location.href = '/';
        }
      });
    } catch (error) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Credenciais inválidas',
        message: 'E-mail ou senha incorretos. Por favor, tente novamente.',
        onConfirm: closeModal
      });
      if (onError) onError();
    }
  };

  return (
    <>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel >E-mail</FormLabel>
                <FormControl>
                  <Input placeholder="joao@yahoo.com" disabled={isLoading} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className='flex flex-col gap-1 lg:gap-3 w-full'>
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Senha</FormLabel>
                  <FormControl>
                    <PasswordInput placeholder="Sua senha" disabled={isLoading} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end w-full pb-2">
              <TransitionLink href="/recuperar-senha" className="text-md text-white hover:underline font-label tracking-wide">
                <Typography variant="subtleLink">
                  Esqueci minha senha
                </Typography>
              </TransitionLink>
            </div>
          </div>

          <Button
            type="submit"
            variant="auth"
            size="auth"
            disabled={isLoading || !form.formState.isValid}
          >
            {isLoading ? (
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
              >
                <Loader2 className="w-5 h-5" />
              </motion.div>
            ) : (
              'Entrar'
            )}
          </Button>
        </form>
      </Form>

      <FeedbackModal
        isOpen={modalState.isOpen}
        onClose={closeModal}
        title={modalState.title}
        message={modalState.message}
        onConfirm={modalState.onConfirm}
        type={modalState.type}
      />
    </>
  );
}
