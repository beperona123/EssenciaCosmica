import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { addressSchema, AddressData } from '../schemas/profile.schema';
import { appToast } from '@/lib/toast';
import { Form, FormField } from '@/reusable/ui/form';
import { EditableSection } from '@/reusable/ui/EditableSection';
import { EditableCepInput, EditableFieldItem, EditableInput, EditableStateSelect } from '@/reusable/ui/EditableField';
import { useCepAutofill } from '@/features/address/hooks/useCepAutofill';
import { CepStatus } from '@/features/address/components/CepStatus';
import { CEP_LOCKED_CLASS, CEP_LOCKED_NOTE } from '@/features/address/components/cepLock';

export interface AddressFormProps {
  initialData?: Partial<AddressData>;
  onSubmit: (data: AddressData) => Promise<void> | void;
  viewState: 'add' | 'edit';
  submitText?: string;
  /** Leaves the form; asks first when there are unsaved changes. Omit to hide "Cancelar". */
  onCancel?: () => void;
}

/**
 * Adding or editing an address is always the edit state
 * (`profile-field-edit-state`): lifted fields, "alterado" marks, and a
 * "Cancelar" that confirms before discarding changes. The address card list
 * is the view state.
 */
export function AddressForm({ initialData, onSubmit, viewState, submitText, onCancel }: AddressFormProps) {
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

  const cepAutofill = useCepAutofill(form, {
    cep: 'zipCode',
    street: 'street',
    number: 'number',
    neighborhood: 'neighborhood',
    city: 'city',
    state: 'state',
  });
  const isLocked = cepAutofill.isLocked;

  const defaultSubmitText = viewState === 'add' ? 'Adicionar endereço' : 'Salvar endereço';

  const handleFormSubmit = cepAutofill.guardSubmit(async (data: AddressData) => {
    // Success feedback is the caller's job — it only fires once the real
    // create/update (and any confirmation step) has actually resolved.
    try {
      await onSubmit(data);
    } catch {
      appToast.error('Erro ao salvar endereço.');
    }
  });

  return (
    <EditableSection
      id="address-form"
      title={viewState === 'add' ? 'Novo endereço' : 'Endereço'}
      isEditing
      onEditingChange={(isEditing) => {
        if (!isEditing) onCancel?.();
      }}
      isDirty={form.formState.isDirty}
      onDiscard={() => form.reset()}
      showHeader={false}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleFormSubmit)} className="flex flex-col justify-center items-stretch gap-4 lg:gap-6 text-left">
          <FormField
            control={form.control}
            name="zipCode"
            render={({ field }) => (
              <EditableFieldItem label="CEP">
                <EditableCepInput placeholder="00000-000" autoComplete="postal-code" {...field} />
              </EditableFieldItem>
            )}
          />

          <FormField
            control={form.control}
            name="street"
            render={({ field }) => (
              <EditableFieldItem label="Rua / Avenida / Travessa">
                <EditableInput placeholder="Sua rua" {...field} />
              </EditableFieldItem>
            )}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
            <FormField
              control={form.control}
              name="number"
              render={({ field }) => (
                <EditableFieldItem label="Número">
                  <EditableInput placeholder="Número" {...field} />
                </EditableFieldItem>
              )}
            />
            <FormField
              control={form.control}
              name="complement"
              render={({ field }) => (
                <EditableFieldItem label="Complemento (opcional)">
                  <EditableInput placeholder="Apto, Bloco..." {...field} />
                </EditableFieldItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="neighborhood"
            render={({ field }) => (
              <EditableFieldItem label="Bairro">
                <EditableInput placeholder="Bairro" {...field} />
              </EditableFieldItem>
            )}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
            <FormField
              control={form.control}
              name="city"
              render={({ field }) => (
                <EditableFieldItem label="Cidade" locked={isLocked} lockedNote={CEP_LOCKED_NOTE}>
                  <EditableInput
                    placeholder="Cidade"
                    readOnly={isLocked}
                    className={isLocked ? CEP_LOCKED_CLASS.light : undefined}
                    {...field}
                  />
                </EditableFieldItem>
              )}
            />
            <FormField
              control={form.control}
              name="state"
              render={({ field }) => (
                <EditableFieldItem label="Estado" locked={isLocked} lockedNote={CEP_LOCKED_NOTE}>
                  <EditableStateSelect
                    locked={isLocked}
                    className={isLocked ? CEP_LOCKED_CLASS.light : undefined}
                    {...field}
                  />
                </EditableFieldItem>
              )}
            />
          </div>

          <CepStatus cepAutofill={cepAutofill} className="text-umber -mt-2" />

          <EditableSection.Actions
            saveLabel={submitText || defaultSubmitText}
            isSaving={form.formState.isSubmitting}
            hideCancel={!onCancel}
          />
        </form>
      </Form>
    </EditableSection>
  );
}
