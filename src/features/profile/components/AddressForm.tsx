import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { CepInput } from '@/reusable/ui/form-inputs/CepInput';
import { Pencil } from 'lucide-react';
import { addressSchema, AddressData } from '../schemas/profile.schema';
import { appToast } from '@/lib/toast';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/reusable/ui/form';

export interface AddressFormProps {
  initialData?: Partial<AddressData>;
  onSubmit: (data: AddressData) => Promise<void> | void;
  viewState: 'add' | 'edit';
  submitText?: string;
}

export function AddressForm({ initialData, onSubmit, viewState, submitText }: AddressFormProps) {
  const [editingFields, setEditingFields] = useState<Set<keyof AddressData>>(new Set());

  const form = useForm<AddressData>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      zipCode: initialData?.zipCode || '',
      street: initialData?.street || '',
      number: initialData?.number || '',
      complement: initialData?.complement || '',
      neighborhood: initialData?.neighborhood || '',
      city: initialData?.city || '',
      state: initialData?.state || '',
      isMain: initialData?.isMain || false,
    },
  });

  const toggleEdit = (field: keyof AddressData) => {
    setEditingFields(prev => {
      const newSet = new Set(prev);
      if (newSet.has(field)) {
        newSet.delete(field);
      } else {
        newSet.add(field);
      }
      return newSet;
    });
  };

  const defaultSubmitText = viewState === 'add' ? 'Adicionar endereço' : 'Salvar endereço';

  const handleFormSubmit = async (data: AddressData) => {
    // Success feedback is the caller's job — it only fires once the real
    // create/update (and any confirmation step) has actually resolved.
    try {
      await onSubmit(data);
    } catch {
      appToast.error('Erro ao salvar endereço.');
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleFormSubmit)} className="flex flex-col justify-center items-stretch gap-2 lg:gap-6 text-left">
        <FormField
          control={form.control}
          name="zipCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-secondary">CEP</FormLabel>
              <div className="relative">
                <FormControl>
                  <CepInput className="flex h-8 lg:h-10 w-full rounded-md border border-surface-container bg-transparent text-sm text-black px-3 py-2 lg:text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-xs md:text-sm" placeholder="CEP" disabled={viewState === 'edit' && !editingFields.has('zipCode')} {...field} />
                </FormControl>
                {viewState === 'edit' && (
                  <button
                    type="button"
                    aria-label="Editar campo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                    onClick={() => toggleEdit('zipCode')}
                  >
                    <Pencil className="text-secondary w-4 h-4" />
                  </button>
                )}
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="street"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-secondary">Rua / Avenida / Travessa</FormLabel>
              <div className="relative">
                <FormControl>
                  <Input variant="onLightBG" placeholder="Sua rua" disabled={viewState === 'edit' && !editingFields.has('street')} {...field} />
                </FormControl>
                {viewState === 'edit' && (
                  <button
                    type="button"
                    aria-label="Editar campo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                    onClick={() => toggleEdit('street')}
                  >
                    <Pencil className="text-secondary w-4 h-4" />
                  </button>
                )}
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-6">
          <FormField
            control={form.control}
            name="number"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-secondary">Número</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input variant="onLightBG" placeholder="Número" disabled={viewState === 'edit' && !editingFields.has('number')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('number')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="complement"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-secondary">Complemento (opcional)</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input variant="onLightBG" placeholder="Apto, Bloco..." disabled={viewState === 'edit' && !editingFields.has('complement')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('complement')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="neighborhood"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-secondary">Bairro</FormLabel>
              <div className="relative">
                <FormControl>
                  <Input variant="onLightBG" placeholder="Bairro" disabled={viewState === 'edit' && !editingFields.has('neighborhood')} {...field} />
                </FormControl>
                {viewState === 'edit' && (
                  <button
                    type="button"
                    aria-label="Editar campo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                    onClick={() => toggleEdit('neighborhood')}
                  >
                    <Pencil className="text-secondary w-4 h-4" />
                  </button>
                )}
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-6">
          <FormField
            control={form.control}
            name="city"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-secondary">Cidade</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input variant="onLightBG" placeholder="Cidade" disabled={viewState === 'edit' && !editingFields.has('city')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('city')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="state"
            render={({ field }) => (
              <FormItem className="text-secondary">
                <FormLabel>Estado</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input variant="onLightBG" placeholder="Estado" maxLength={2} disabled={viewState === 'edit' && !editingFields.has('state')} {...field} />
                  </FormControl>
                  {viewState === 'edit' && (
                    <button
                      type="button"
                      aria-label="Editar campo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer opacity-50 hover:opacity-100"
                      onClick={() => toggleEdit('state')}
                    >
                      <Pencil className="text-secondary w-4 h-4" />
                    </button>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>


        <div className="flex gap-4 pt-4 justify-center itens-center">
          <Button type="submit" variant="auth" size="lg" isLoading={form.formState.isSubmitting}>
            {submitText || defaultSubmitText}
          </Button>
        </div>

      </form>
    </Form>
  );
}
