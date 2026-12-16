"use client";

import React from 'react';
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
import type { CepAutofill } from '@/features/address/hooks/useCepAutofill';
import type { ProfileDetailsValues } from '../schemas/profileDetails.schema';

// 16px no mobile evita auto-zoom do iOS no foco; placeholder usa cor do card atenuada para manter contraste >= 3:1
const FIELD_CLASS = 'h-10 text-base md:text-sm placeholder:text-[color:var(--color-text-on-image-dark)]/75';
// Usa token claro de erro porque o vermelho padrão falha no contraste AA sobre o card escuro
const MESSAGE_CLASS = 'text-error-container';

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="h3" color="dark-bg" as="h2" className="text-left font-label">
      {children}
    </Typography>
  );
}

// Grupo de campos sem <form> próprio: consome o contexto de react-hook-form do pai (nomes alinham com profileDetailsSchema)
export function ProfileDetailsFields({ leadingPersonalFields, cepAutofill }: {
  leadingPersonalFields?: React.ReactNode;
  cepAutofill?: CepAutofill;
} = {}) {
  const { control } = useFormContext<ProfileDetailsValues>();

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
            <FormItem><FormLabel>Cidade</FormLabel><FormControl><Input className={FIELD_CLASS} placeholder="Cidade" {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
          <FormField control={control} name="state" render={({ field }) => (
            <FormItem><FormLabel>Estado</FormLabel><FormControl><StateSelect className={FIELD_CLASS} {...field} /></FormControl><FormMessage className={MESSAGE_CLASS} /></FormItem>
          )} />
        </div>
        <CepStatus cepAutofill={cepAutofill} className="text-[color:var(--color-text-on-image-dark)]" />
      </section>
    </div>
  );
}
