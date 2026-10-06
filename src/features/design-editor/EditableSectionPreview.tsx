"use client";

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Form, FormField } from '@/reusable/ui/form';
import { Input } from '@/reusable/ui/input';
import { EditableSection } from '@/reusable/ui/EditableSection';
import { EditableFieldItem, EditableInput, EditablePhoneInput } from '@/reusable/ui/EditableField';

/**
 * `/perfil`'s view/edit pattern (`profile-field-edit-state`): the section in
 * view, "Editar" to lift it into edit, plus both input variants side by side.
 */
export function EditableSectionPreview() {
  const [isEditing, setIsEditing] = useState(false);
  const form = useForm({ defaultValues: { firstName: 'Marina', phone: '(11) 91234-5678' } });

  return (
    <div className="flex flex-col gap-8 bg-surface p-6 rounded-[var(--radius)]">
      <EditableSection
        id="design-editor-preview"
        title="Dados pessoais"
        editingTitle="Editando dados pessoais"
        editLabel="Editar dados pessoais"
        isEditing={isEditing}
        onEditingChange={setIsEditing}
        isDirty={form.formState.isDirty}
        onDiscard={() => form.reset()}
      >
        <Form {...form}>
          <form
            className="grid grid-cols-1 md:grid-cols-2 gap-6"
            onSubmit={form.handleSubmit((data) => {
              form.reset(data);
              setIsEditing(false);
            })}
          >
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <EditableFieldItem label="Nome">
                  <EditableInput {...field} />
                </EditableFieldItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <EditableFieldItem label="Telefone">
                  <EditablePhoneInput {...field} />
                </EditableFieldItem>
              )}
            />
            <div className="md:col-span-2">
              <EditableSection.Actions saveLabel="Salvar alterações" />
            </div>
          </form>
        </Form>
      </EditableSection>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Input variant="readOnlyView" readOnly defaultValue="readOnlyView — valor salvo" aria-label="readOnlyView" />
        <Input variant="editOnLight" defaultValue="editOnLight — em edição" aria-label="editOnLight" />
      </div>
    </div>
  );
}
