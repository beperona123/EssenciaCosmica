"use client";

import React from 'react';
import { cn } from '@/lib/utils';
import { useFormContext } from 'react-hook-form';
import { Typography } from '@/reusable/ui/typography';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/reusable/ui/form';
import { Input } from '@/reusable/ui/input';
import { CpfInput } from '@/reusable/ui/form-inputs/CpfInput';
import { PhoneInput } from '@/reusable/ui/form-inputs/PhoneInput';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { StateSelect } from '@/reusable/ui/form-inputs/StateSelect';
import { maskedField } from '@/reusable/ui/form-inputs/maskedField';
import { CepStatus } from '@/features/address/components/CepStatus';
import { CEP_LOCKED_CLASS, CEP_LOCKED_NOTE } from '@/features/address/components/cepLock';
import type { CepAutofill } from '@/features/address/hooks/useCepAutofill';
import type { ProfileDetailsValues } from '../schemas/profileDetails.schema';

/**
 * One size for every field, masked or not: 16px text on phones (smaller makes
 * iOS zoom in on focus), the shared 14px from md up. Placeholders use the
 * card's text color, dimmed: the input's `muted-foreground` token isn't
 * defined, and the browser's gray falls below 3:1 on the card.
 */
const FIELD_CLASS = 'h-10 text-base md:text-sm placeholder:text-[color:var(--color-text-on-image-dark)]/75';
/** Errors on the dark auth card use the light error token; the default red fails AA there. */
const MESSAGE_CLASS = 'text-error-container';

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="h3" color="dark-bg" as="h2" className="text-left font-label">
      {children}
    </Typography>
  );
}

/**
 * CPF, phone and main address, grouped as the buyer reads them: who they are,
 * then where the order goes (CEP first, so an address lookup can slot in
 * later). A field group, not a form — it reads the parent's form through
 * react-hook-form's context, so the parent keeps its own schema and submit
 * (`complete-profile-page-redesign` D2). Field names match `profileDetailsSchema`.
 */
export function ProfileDetailsFields({ leadingPersonalFields, cepAutofill }: {
  /** Extra "Seus dados" fields placed before CPF (sign-up adds name and surname). */
  leadingPersonalFields?: React.ReactNode;
  /** The parent's `useCepAutofill(form)` — the parent also wraps its submit with `guardSubmit`. */
  cepAutofill?: CepAutofill;
} = {}) {
  const { control } = useFormContext<ProfileDetailsValues>();
  const isLocked = cepAutofill?.isLocked ?? false;

  return (
    <div className="flex flex-col gap-8 w-full">
      <section className="space-y-4">
        <SectionHeading>Seus dados</SectionHeading>
        {leadingPersonalFields}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField control={control} name="cpf" render={({ field }) => (
            <FormItem><FormLabel>CPF</FormLabel><FormControl><CpfInput className={FIELD_CLASS} placeholder="000.000.000-00" {...maskedField(field)} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
          <FormField control={control} name="phone" render={({ field }) => (
            <FormItem><FormLabel>Telefone</FormLabel><FormControl><PhoneInput className={FIELD_CLASS} placeholder="(00) 00000-0000" {...maskedField(field)} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
        </div>
      </section>

      <section className="space-y-4">
        <SectionHeading>Endereço de entrega</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField control={control} name="cep" render={({ field }) => (
            <FormItem><FormLabel>CEP</FormLabel><FormControl><CepInput className={FIELD_CLASS} placeholder="00000-000" autoComplete="postal-code" {...maskedField(field)} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
        </div>
        <FormField control={control} name="street" render={({ field }) => (
          <FormItem><FormLabel>Rua</FormLabel><FormControl><Input className={FIELD_CLASS} placeholder="Nome da rua" {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
        )} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField control={control} name="number" render={({ field }) => (
            <FormItem><FormLabel>Número</FormLabel><FormControl><Input className={FIELD_CLASS} placeholder="123 ou S/N" {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
          <FormField control={control} name="complement" render={({ field }) => (
            <FormItem><FormLabel>Complemento (opcional)</FormLabel><FormControl><Input className={FIELD_CLASS} placeholder="Apto, bloco, sala" {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
        </div>
        <FormField control={control} name="neighborhood" render={({ field }) => (
          <FormItem><FormLabel>Bairro</FormLabel><FormControl><Input className={FIELD_CLASS} placeholder="Bairro" {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
        )} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField control={control} name="city" render={({ field }) => (
            <FormItem><FormLabel>Cidade</FormLabel><FormControl locked={isLocked} lockedNote={CEP_LOCKED_NOTE}><Input className={cn(FIELD_CLASS, isLocked && CEP_LOCKED_CLASS.dark)} placeholder="Cidade" readOnly={isLocked} {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
          <FormField control={control} name="state" render={({ field }) => (
            <FormItem><FormLabel>Estado</FormLabel><FormControl locked={isLocked} lockedNote={CEP_LOCKED_NOTE}><StateSelect className={cn(FIELD_CLASS, isLocked && CEP_LOCKED_CLASS.dark)} locked={isLocked} {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
        </div>
        <CepStatus cepAutofill={cepAutofill} className="text-[color:var(--color-text-on-image-dark)]" />
      </section>
    </div>
  );
}
