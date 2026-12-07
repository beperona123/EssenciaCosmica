"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { apiErrorMessage } from '@/lib/httpError';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import Link from 'next/link';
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
import { loginSchema } from '@/schemas/auth.schema';
import axios from 'axios';
import '@/lib/httpClient';
import { Typography } from '@/reusable/ui/typography';

interface LoginFormProps {
  onSuccess?: () => void;
  onError?: () => void;
}

export function LoginForm({ onSuccess, onError }: LoginFormProps) {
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
    mode: 'onSubmit',
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const el = formRef.current;
    if (!el) return;
    const emailEl = el.elements.namedItem('email') as HTMLInputElement | null;
    const passwordEl = el.elements.namedItem('password') as HTMLInputElement | null;
    if (emailEl?.value && !form.getValues('email')) {
      form.setValue('email', emailEl.value);
    }
    if (passwordEl?.value && !form.getValues('password')) {
      form.setValue('password', passwordEl.value);
    }
  }, [form]);

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (values: z.infer<typeof loginSchema>) => {
    try {
      await axios.post('/api/auth/login', { email: values.email, password: values.password });
      
      setModalState({
        isOpen: true,
        type: 'success',
        title: 'Sucesso',
        message: 'Login realizado com sucesso.',
        onConfirm: () => {
          closeModal();
          if (onSuccess) {
            onSuccess();
          } else {
            // Full reload on purpose: the server-rendered header and session must reflect the new login.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.href = '/';
          }
        }
      });
    } catch (error) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Erro no Login',
        message: apiErrorMessage(error, 'Ocorreu um erro inesperado'),
        onConfirm: closeModal
      });
      if (onError) onError();
    }
  };

  return (
    <>
      <Form {...form}>
        <form ref={formRef} onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full">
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
              <Link href="/recuperar-senha" className="text-md text-white hover:underline font-label tracking-wide">
                <Typography variant="subtleLink">
                  Esqueci minha senha
                </Typography>
              </Link>
            </div>
          </div>

          <Button
            type="submit"
            variant="auth"
            size="auth"
            isLoading={isLoading}
          >
            Entrar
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
