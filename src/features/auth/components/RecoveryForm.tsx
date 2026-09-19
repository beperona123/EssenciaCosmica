"use client";

import React, { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { Button } from '@/reusable/ui/button';
import { TransitionLink } from '@/reusable/ui/TransitionLink';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

const recoverySchema = z.object({
  email: z.string().email('E-mail inválido'),
});

export function RecoveryForm() {
  const [isSuccess, setIsSuccess] = useState(false);

  const form = useForm({
    defaultValues: { email: '' },
    resolver: zodResolver(recoverySchema),
    mode: 'onSubmit',
  });

  const email = useWatch({ control: form.control, name: 'email' });

  const onSubmit = () => {
    // Generic message as per OWASP — this legacy form (design-editor preview
    // only) does not call an endpoint; the real flow is RecoveryFlow.
    setIsSuccess(true);
  };

  if (isSuccess) {
    return (
      <div className="flex flex-col items-center justify-center text-center space-y-4">
        <Typography variant="h3" as="h1">Verifique seu E-mail</Typography>
        <Typography variant="body" className="text-gray-600">
          Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha.
        </Typography>
        <TransitionLink href="/login" className="mt-4 text-primary hover:underline font-label uppercase text-sm">
          Voltar para o login
        </TransitionLink>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
      <Typography variant="h3" as="h1">Recuperar Senha</Typography>
      <Typography variant="body" className="text-gray-600 mb-4">
        Informe seu e-mail para receber um link de recuperação.
      </Typography>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full text-left">
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>E-mail</FormLabel>
                <FormControl>
                  <Input placeholder="Seu e-mail" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" variant="auth" size="auth" disabled={!email || email.length === 0}>
            Recuperar Senha
          </Button>
        </form>
      </Form>
    </div>
  );
}
