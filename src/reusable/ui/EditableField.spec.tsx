import '@testing-library/jest-dom';
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm, useWatch, type Control } from 'react-hook-form';
import { Form, FormField } from './form';
import { EditableSection } from './EditableSection';
import { EditableFieldItem, EditablePhoneInput } from './EditableField';

function FormValue({ control }: { control: Control<{ phone: string }> }) {
  return <output data-testid="form-value">{useWatch({ control, name: 'phone' })}</output>;
}

function PhoneSection() {
  const [isEditing, setIsEditing] = useState(false);
  const form = useForm({ defaultValues: { phone: '(11) 99999-9999' } });
  return (
    <EditableSection
      id="phone"
      title="Contato"
      editLabel="Editar contato"
      isEditing={isEditing}
      onEditingChange={setIsEditing}
      isDirty={form.formState.isDirty}
      onDiscard={() => form.reset()}
    >
      <Form {...form}>
        <form>
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <EditableFieldItem label="Telefone">
                <EditablePhoneInput {...field} />
              </EditableFieldItem>
            )}
          />
          <FormValue control={form.control} />
        </form>
      </Form>
    </EditableSection>
  );
}

describe('Editable masked inputs', () => {
  it('take the section style: the quiet outline in view, the lifted field in edit, no stray variant attribute', () => {
    render(<PhoneSection />);
    const input = screen.getByLabelText('Telefone');
    expect(input).toHaveAttribute('readonly');
    expect(input.className.split(/\s+/)).toContain('border-umber/35');
    expect(input).not.toHaveAttribute('variant');

    fireEvent.click(screen.getByRole('button', { name: 'Editar contato' }));
    expect(input).not.toHaveAttribute('readonly');
    expect(input.className.split(/\s+/)).toContain('border-umber');
    expect(input.className.split(/\s+/)).toContain('bg-pure-white/60');
  });

  it('keep the form value in step with the re-masked field (dynamic phone mask)', async () => {
    const user = userEvent.setup();
    render(<PhoneSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar contato' }));

    const input = screen.getByLabelText('Telefone');
    await user.clear(input);
    await user.type(input, '11988887777');

    expect(input).toHaveValue('(11) 98888-7777');
    expect(screen.getByTestId('form-value')).toHaveTextContent('(11) 98888-7777');
    expect(screen.getByText('alterado')).toBeInTheDocument();
  });
});
