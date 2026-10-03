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

function LockedHarness({ locked }: { locked: boolean }) {
  const form = useForm({ defaultValues: { city: 'São Paulo' } });
  return (
    <Form {...form}>
      <form>
        <FormField
          control={form.control}
          name="city"
          render={({ field }) => (
            <FormItem>
              <div>
                <FormLabel>Cidade</FormLabel>
                <FormChangedMark />
              </div>
              <FormControl locked={locked} lockedNote="Preenchido pelo CEP.">
                <input readOnly={locked} {...field} />
              </FormControl>
            </FormItem>
          )}
        />
      </form>
    </Form>
  );
}

describe('FormControl locked', () => {
  it('adds a lock and a visually hidden note to the field description, keeping the item\'s own ids', () => {
    render(<LockedHarness locked />);
    const input = screen.getByLabelText('Cidade');

    expect(input).toHaveAccessibleDescription('Preenchido pelo CEP.');
    expect(screen.getByText('Preenchido pelo CEP.')).toHaveClass('sr-only');
    expect(input.parentElement?.querySelector('[data-locked-icon]')).not.toBeNull();
    // The item's description id (used by the "alterado" mark) is still referenced.
    expect(input.getAttribute('aria-describedby')?.split(' ')).toHaveLength(2);
  });

  it('shows neither the lock nor the note while unlocked', () => {
    render(<LockedHarness locked={false} />);
    const input = screen.getByLabelText('Cidade');

    expect(screen.queryByText('Preenchido pelo CEP.')).not.toBeInTheDocument();
    expect(input.parentElement?.querySelector('[data-locked-icon]')).toBeNull();
  });
});
