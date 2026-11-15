"use client";

import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';

import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { useOptionalTransition } from '@/reusable/providers/TransitionProvider';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Form } from '@/reusable/ui/form';

import { completeProfileAction } from '@/actions/profileActions';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { ProfileDetailsFields } from '@/features/profile/components/ProfileDetailsFields';
import { completeProfileSchema } from '@/features/profile/schemas/profileDetails.schema';
import { TermsAcceptanceField } from '@/features/auth/components/TermsAcceptanceField';
import { appToast } from '@/lib/toast';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { postSaveDestination } from '@/lib/auth/returnTo';
import { useCepAutofill } from '@/features/address/hooks/useCepAutofill';
import { useCartStore } from '@/store/useCartStore';

/**
 * The buyer's last account step before buying — on the same rough card as
 * sign-up, with the same fields (`complete-profile-page-redesign`). A brand-new
 * Google account is greeted inline at the top of the card.
 */
export default function CompleteProfilePage() {
  const router = useRouter();
  const transition = useOptionalTransition();
  const { refreshUser } = useAuth();
  const isCheckoutFlow = useCartStore((s) => s.isCheckoutFlow);
  // Synchronous guard: two clicks in the same tick submit once.
  const { pending: isLoading, run } = useAsyncGuard();

  const form = useForm<z.input<typeof completeProfileSchema>, unknown, z.output<typeof completeProfileSchema>>({
    resolver: zodResolver(completeProfileSchema),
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
      agreeToTerms: false,
    },
  });

  const cepAutofill = useCepAutofill(form);

  const onSubmit = cepAutofill.guardSubmit((data: z.output<typeof completeProfileSchema>) => run(async () => {
    const result = await completeProfileAction({
      agreeToTerms: data.agreeToTerms,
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

    if ('error' in result) {
      appToast.error(result.error);
      return;
    }
    // completeProfileAction reissued the accessToken cookie server-side,
    // but a client-side navigation doesn't remount AuthProvider — without
    // this, a page checking isProfileComplete would see the stale value
    // and bounce straight back here.
    await refreshUser();
    appToast.success('Cadastro completo.');
    const destination = postSaveDestination(new URLSearchParams(window.location.search).get('returnTo'), isCheckoutFlow);
    if (transition) {
      await transition.navigate(destination);
    } else {
      router.push(destination);
    }
  }));

  return (
    <>
      <PublicHeader animateIntro={false} />
      <AuthLayout>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="w-full max-w-2xl flex flex-col gap-8">
            <div className="flex flex-col items-center gap-3 text-center">
              <Typography variant="h1" as="h1" color="dark-bg">
                Complete seu cadastro
              </Typography>
              <Typography variant="body" color="dark-bg">
                Seu CPF e endereço vão na nota fiscal e na entrega do pedido.
              </Typography>
            </div>

            <ProfileDetailsFields cepAutofill={cepAutofill} />

            <TermsAcceptanceField />

            <Button type="submit" variant="auth" size="auth" isLoading={isLoading}>
              Salvar e continuar
            </Button>
          </form>
        </Form>
      </AuthLayout>
    </>
  );
}
