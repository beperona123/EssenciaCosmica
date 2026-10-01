"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/reusable/ui/form';
import { Input } from '@/reusable/ui/input';
import { PhoneInput } from '@/reusable/ui/form-inputs/PhoneInput';
import { CpfInput } from '@/reusable/ui/form-inputs/CpfInput';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';

import { completeProfileAction } from '@/actions/profileActions';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { AuthOutcomeNotice } from '@/features/auth/components/AuthOutcomeNotice';

const schema = z.object({
  cpf: z.string().min(14, 'CPF inválido'),
  phone: z.string().min(14, 'Telefone inválido'),
  street: z.string().min(1, 'Rua é obrigatória'),
  number: z.string().min(1, 'Número é obrigatório'),
  complement: z.string().optional(),
  neighborhood: z.string().min(1, 'Bairro é obrigatório'),
  cep: z.string().min(8, 'CEP inválido'),
  city: z.string().min(1, 'Cidade é obrigatória'),
  state: z.string().min(2, 'Estado inválido'),
});

type CompleteProfileForm = z.infer<typeof schema>;

export default function CompleteProfilePage() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [isLoading, setIsLoading] = useState(false);

  const form = useForm<CompleteProfileForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      cpf: '',
      phone: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      cep: '',
      city: '',
      state: '',
    }
  });

  const onSubmit = async (data: CompleteProfileForm) => {
    setIsLoading(true);
    const result = await completeProfileAction({
      cpf: data.cpf,
      phone: data.phone,
      address: {
        cep: data.cep,
        street: data.street,
        number: data.number,
        complement: data.complement,
        neighborhood: data.neighborhood,
        city: data.city,
        state: data.state
      }
    });
    setIsLoading(false);

    if (result.error) {
      toast.error(result.error);
    } else {
      // completeProfileAction reissued the accessToken cookie server-side,
      // but a client-side router.push doesn't remount AuthProvider — without
      // this, ProfilePage would see the stale isProfileComplete: false still
      // in context and immediately bounce back here.
      await refreshUser();
      toast.success('Perfil completo com sucesso!');
      router.push('/perfil');
    }
  };

  return (
    <main className="flex flex-col min-h-screen">
      <PublicHeader animateIntro={false} />
      <div className="flex-1 flex flex-col items-center justify-center p-6 w-full max-w-2xl mx-auto pt-32">
        <Typography variant="h1" className="mb-8 text-center">
          Complete seu perfil
        </Typography>
        <Typography variant="body" className="mb-8 text-center">
          Para realizar pedidos e acessar o seu painel, precisamos de alguns dados adicionais.
        </Typography>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 w-full bg-white/5 p-8 rounded-xl border border-white/10">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField control={form.control} name="cpf" render={({ field }) => (
                <FormItem><FormLabel>CPF</FormLabel><FormControl><CpfInput placeholder="000.000.000-00" {...field} /></FormControl><FormMessage /></FormItem>
              )} />

              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem><FormLabel>Telefone</FormLabel><FormControl><PhoneInput placeholder="(00) 00000-0000" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            <Typography variant="h3" className="mt-6 mb-4">Endereço Principal</Typography>

            <FormField control={form.control} name="cep" render={({ field }) => (
              <FormItem><FormLabel>CEP</FormLabel><FormControl><CepInput placeholder="00000-000" {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="street" render={({ field }) => (
              <FormItem><FormLabel>Rua</FormLabel><FormControl><Input placeholder="Nome da rua" {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="number" render={({ field }) => (
                <FormItem><FormLabel>Número</FormLabel><FormControl><Input placeholder="123" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="neighborhood" render={({ field }) => (
                <FormItem><FormLabel>Bairro</FormLabel><FormControl><Input placeholder="Bairro" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            <FormField control={form.control} name="complement" render={({ field }) => (
              <FormItem><FormLabel>Complemento (opcional)</FormLabel><FormControl><Input placeholder="Apto, Sala..." {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="city" render={({ field }) => (
                <FormItem><FormLabel>Cidade</FormLabel><FormControl><Input placeholder="Sua cidade" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="state" render={({ field }) => (
                <FormItem><FormLabel>Estado</FormLabel><FormControl><Input placeholder="Seu estado (Ex: SP)" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            <Button type="submit" className="w-full mt-8" isLoading={isLoading}>
              Salvar e Continuar
            </Button>
          </form>
        </Form>
      </div>
      <AuthOutcomeNotice />
    </main>
  );
}
