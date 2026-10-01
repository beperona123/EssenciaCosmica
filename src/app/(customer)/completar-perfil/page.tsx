"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Form } from '@/reusable/ui/form';

import { completeProfileAction } from '@/actions/profileActions';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { AuthOutcomeNotice } from '@/features/auth/components/AuthOutcomeNotice';
import { ProfileDetailsFields } from '@/features/profile/components/ProfileDetailsFields';
import { profileDetailsSchema, type ProfileDetailsValues } from '@/features/profile/schemas/profileDetails.schema';
import { postSaveDestination } from '@/features/profile/lib/returnTo';
import { useCepAutofill } from '@/features/address/hooks/useCepAutofill';
import { useCartStore } from '@/store/useCartStore';

/**
 * The buyer's last account step before buying — on the same rough card as
 * sign-up, with the same fields (`complete-profile-page-redesign`). A brand-new
 * Google account is greeted inline at the top of the card.
 */
export default function CompleteProfilePage() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const isCheckoutFlow = useCartStore((s) => s.isCheckoutFlow);
  const [isLoading, setIsLoading] = useState(false);

  const form = useForm<ProfileDetailsValues>({
    resolver: zodResolver(profileDetailsSchema),
    defaultValues: {
      cpf: '',
      phone: '',
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
    },
  });

  const cepAutofill = useCepAutofill(form);

  const onSubmit = cepAutofill.guardSubmit(async (data: ProfileDetailsValues) => {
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
        state: data.state,
      },
    });
    setIsLoading(false);

    if (result.error) {
      toast.error(result.error);
      return;
    }
    // completeProfileAction reissued the accessToken cookie server-side,
    // but a client-side navigation doesn't remount AuthProvider — without
    // this, a page checking isProfileComplete would see the stale value
    // and bounce straight back here.
    await refreshUser();
    toast.success('Cadastro completo.');
    router.push(postSaveDestination(new URLSearchParams(window.location.search).get('returnTo'), isCheckoutFlow));
  });

  return (
    <>
      <PublicHeader animateIntro={false} />
      <AuthLayout>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="w-full max-w-2xl flex flex-col gap-8">
            <div className="flex flex-col items-center gap-3 text-center">
              <AuthOutcomeNotice inline name={user?.firstName} />
              <Typography variant="h1" as="h1" color="dark-bg">
                Complete seu cadastro
              </Typography>
              <Typography variant="body" color="dark-bg">
                Seu CPF e endereço vão na nota fiscal e na entrega do pedido.
              </Typography>
            </div>

            <ProfileDetailsFields cepAutofill={cepAutofill} />

            <Button type="submit" variant="auth" size="auth" isLoading={isLoading}>
              Salvar e continuar
            </Button>
          </form>
        </Form>
      </AuthLayout>
    </>
  );
}
