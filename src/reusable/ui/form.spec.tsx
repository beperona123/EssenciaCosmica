import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { useForm } from 'react-hook-form';
import { Form, FormControl, FormField, FormItem, FormLabel, FormChangedMark } from './form';

function Harness() {
  const form = useForm({ defaultValues: { phone: '(11) 91234-5678' } });
  return (
    <Form {...form}>
      <form>
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <div>
                <FormLabel>Telefone</FormLabel>
                <FormChangedMark />
              </div>
              <FormControl>
                <input {...field} />
              </FormControl>
            </FormItem>
          )}
        />
      </form>
    </Form>
  );
}

describe('FormChangedMark', () => {
  it('marks a field "alterado" while it differs from its saved value, linked via aria-describedby', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Telefone');
    expect(screen.queryByText('alterado')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '(11) 90000-0000' } });
    const mark = screen.getByText('alterado');
    expect(mark).toBeInTheDocument();
    const markId = mark.closest('[id]')?.getAttribute('id');
    expect(markId).toBeTruthy();
    expect(input.getAttribute('aria-describedby')).toContain(markId!);

    fireEvent.change(input, { target: { value: '(11) 91234-5678' } });
    expect(screen.queryByText('alterado')).not.toBeInTheDocument();
  });
});
