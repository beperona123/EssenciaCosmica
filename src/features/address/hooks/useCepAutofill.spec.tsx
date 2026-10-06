import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { useForm, useWatch, type Control } from 'react-hook-form';
import { lookupCepAction } from '@/actions/addressActions';
import { useCepAutofill } from './useCepAutofill';

const PAULISTA = { cep: '01310100', street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' };
const POCONE = { cep: '78175000', street: '', neighborhood: '', city: 'Poconé', state: 'MT' };

type Values = { cep: string; street: string; number: string; neighborhood: string; city: string; state: string };
const EMPTY: Values = { cep: '', street: '', number: '', neighborhood: '', city: '', state: '' };

function Show({ control }: { control: Control<Values> }) {
  const values = useWatch({ control });
  return <output data-testid="values">{JSON.stringify(values)}</output>;
}

function Harness({ defaults = EMPTY, onValid = jest.fn() }: { defaults?: Values; onValid?: (v: Values) => void }) {
  const form = useForm<Values>({ defaultValues: defaults });
  const cep = useCepAutofill(form);
  return (
    <form onSubmit={form.handleSubmit(cep.guardSubmit(onValid))}>
      <input aria-label="CEP" {...form.register('cep')} />
      <input aria-label="Número" {...form.register('number')} />
      <span data-testid="status">{cep.status}</span>
      <span data-testid="locked">{String(cep.isLocked)}</span>
      <span data-testid="hint">{cep.hint ?? ''}</span>
      <span data-testid="cep-error">{form.formState.errors.cep?.message ?? ''}</span>
      <Show control={form.control} />
      <button type="submit">salvar</button>
    </form>
  );
}

const values = () => JSON.parse(screen.getByTestId('values').textContent || '{}') as Values;
const typeCep = (value: string) => fireEvent.change(screen.getByLabelText('CEP'), { target: { value } });

describe('useCepAutofill', () => {
  const lookup = lookupCepAction as jest.Mock;

  beforeEach(() => {
    lookup.mockReset();
  });

  it('does nothing until the CEP has 8 digits', () => {
    render(<Harness />);
    typeCep('01310-1');
    expect(lookup).not.toHaveBeenCalled();
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
  });

  it('fills street, neighbourhood, city and UF, locks city/UF, and focuses the number', async () => {
    lookup.mockResolvedValue({ status: 'found', address: PAULISTA });
    render(<Harness />);

    typeCep('01310-100');

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('found'));
    expect(lookup).toHaveBeenCalledWith('01310-100');
    expect(values()).toMatchObject({ street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' });
    expect(screen.getByTestId('locked')).toHaveTextContent('true');
    expect(screen.getByLabelText('Número')).toHaveFocus();
  });

  it('a CEP covering a whole city keeps the street and neighbourhood the buyer typed', async () => {
    lookup.mockResolvedValue({ status: 'found', address: POCONE });
    render(<Harness defaults={{ ...EMPTY, street: 'Rua das Flores', neighborhood: 'Centro' }} />);

    typeCep('78175-000');

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('found'));
    expect(values()).toMatchObject({ street: 'Rua das Flores', neighborhood: 'Centro', city: 'Poconé', state: 'MT' });
  });

  it('a whole-city CEP clears the street and neighbourhood an earlier lookup filled in', async () => {
    lookup
      .mockResolvedValueOnce({ status: 'found', address: PAULISTA })
      .mockResolvedValueOnce({ status: 'found', address: POCONE });
    render(<Harness />);

    typeCep('01310-100');
    await waitFor(() => expect(values().street).toBe('Avenida Paulista'));
    typeCep('78175-000');

    await waitFor(() => expect(values().city).toBe('Poconé'));
    expect(values()).toMatchObject({ street: '', neighborhood: '' });
  });

  it('a CEP that arrives alone (carried from the cart) is filled in, not just checked', async () => {
    lookup.mockResolvedValue({ status: 'found', address: PAULISTA });
    render(<Harness defaults={{ ...EMPTY, cep: '01310-100' }} />);

    await waitFor(() => expect(values().city).toBe('São Paulo'));
    expect(values()).toMatchObject({ street: 'Avenida Paulista', neighborhood: 'Bela Vista', state: 'SP' });
    expect(screen.getByTestId('locked')).toHaveTextContent('true');
    // Not on mount: the buyer may be reading the form top to bottom.
    expect(screen.getByLabelText('Número')).not.toHaveFocus();
  });

  it('not_found sets the CEP error and blocks submit', async () => {
    lookup.mockResolvedValue({ status: 'not_found' });
    const onValid = jest.fn();
    render(<Harness onValid={onValid} />);

    typeCep('99999-999');
    await waitFor(() => expect(screen.getByTestId('cep-error')).toHaveTextContent('CEP não encontrado'));

    fireEvent.click(screen.getByRole('button', { name: 'salvar' }));
    await waitFor(() => expect(screen.getByTestId('cep-error')).toHaveTextContent('CEP não encontrado'));
    expect(onValid).not.toHaveBeenCalled();
    expect(screen.getByTestId('locked')).toHaveTextContent('false');
  });

  it('keeps the not-found error when submit fails validation on other fields', async () => {
    lookup.mockResolvedValue({ status: 'not_found' });
    function WithRequiredNumber() {
      const form = useForm<Values>({ defaultValues: EMPTY });
      const cep = useCepAutofill(form);
      return (
        <form onSubmit={form.handleSubmit(cep.guardSubmit(jest.fn()))}>
          <input aria-label="CEP" {...form.register('cep')} />
          <input aria-label="Número" {...form.register('number', { required: 'Número é obrigatório' })} />
          <span data-testid="cep-error">{form.formState.errors.cep?.message ?? ''}</span>
          <span data-testid="number-error">{form.formState.errors.number?.message ?? ''}</span>
          <button type="submit">salvar</button>
        </form>
      );
    }
    render(<WithRequiredNumber />);

    typeCep('99999-999');
    await waitFor(() => expect(screen.getByTestId('cep-error')).toHaveTextContent('CEP não encontrado'));

    fireEvent.click(screen.getByRole('button', { name: 'salvar' }));
    await waitFor(() => expect(screen.getByTestId('number-error')).toHaveTextContent('Número é obrigatório'));
    await waitFor(() => expect(screen.getByTestId('cep-error')).toHaveTextContent('CEP não encontrado'));
  });

  it('unavailable shows the manual-entry hint and locks nothing', async () => {
    lookup.mockResolvedValue({ status: 'unavailable' });
    render(<Harness />);

    typeCep('00000-001');

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unavailable'));
    expect(screen.getByTestId('hint')).toHaveTextContent('Preencha o endereço manualmente');
    expect(screen.getByTestId('locked')).toHaveTextContent('false');
  });

  it('a rate-limited or failed call is treated as unavailable', async () => {
    lookup.mockRejectedValueOnce(new Error('network'));
    render(<Harness />);
    typeCep('01310-100');
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unavailable'));
  });

  it('ignores a stale answer when the CEP changed meanwhile', async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    lookup
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ status: 'found', address: POCONE });
    render(<Harness />);

    typeCep('01310-100');
    typeCep('78175-000');
    await waitFor(() => expect(values().city).toBe('Poconé'));

    await act(async () => resolveFirst({ status: 'found', address: PAULISTA }));
    expect(values().city).toBe('Poconé');
  });

  it('editing the CEP unlocks city/UF until the next lookup', async () => {
    lookup.mockResolvedValue({ status: 'found', address: PAULISTA });
    render(<Harness />);
    typeCep('01310-100');
    await waitFor(() => expect(screen.getByTestId('locked')).toHaveTextContent('true'));

    typeCep('01310-1');
    expect(screen.getByTestId('locked')).toHaveTextContent('false');
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
  });

  describe('an address that already has a CEP (editing)', () => {
    it('verifies it once on mount and locks city/UF only when they match, without overwriting', async () => {
      lookup.mockResolvedValue({ status: 'found', address: PAULISTA });
      render(<Harness defaults={{ ...EMPTY, cep: '01310-100', street: 'Av. Paulista', neighborhood: 'Centro', city: 'sao paulo', state: 'SP' }} />);

      await waitFor(() => expect(screen.getByTestId('locked')).toHaveTextContent('true'));
      expect(values()).toMatchObject({ street: 'Av. Paulista', neighborhood: 'Centro', city: 'sao paulo' });
      expect(screen.getByLabelText('Número')).not.toHaveFocus();
    });

    it('leaves city/UF unlocked when they don\'t match', async () => {
      lookup.mockResolvedValue({ status: 'found', address: PAULISTA });
      render(<Harness defaults={{ ...EMPTY, cep: '01310-100', city: 'Campinas', state: 'SP' }} />);

      await waitFor(() => expect(lookup).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('found'));
      expect(screen.getByTestId('locked')).toHaveTextContent('false');
      expect(values().city).toBe('Campinas');
    });

    it('a saved CEP now answered "not found" does not block saving other changes', async () => {
      // The server only re-checks a CEP that changes, so the form must not refuse it either.
      lookup.mockResolvedValue({ status: 'not_found' });
      const onValid = jest.fn();
      render(<Harness onValid={onValid} defaults={{ ...EMPTY, cep: '01310-100', city: 'São Paulo', state: 'SP' }} />);
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('not_found'));

      fireEvent.click(screen.getByRole('button', { name: 'salvar' }));

      await waitFor(() => expect(onValid).toHaveBeenCalled());
      expect(screen.getByTestId('cep-error')).toHaveTextContent('');
    });

    it('a saved lowercase UF is normalised to the CEP\'s, so the lock never holds a value the list rejects', async () => {
      lookup.mockResolvedValue({ status: 'found', address: PAULISTA });
      render(<Harness defaults={{ ...EMPTY, cep: '01310-100', city: 'São Paulo', state: 'sp' }} />);

      await waitFor(() => expect(screen.getByTestId('locked')).toHaveTextContent('true'));
      expect(values().state).toBe('SP');
    });
  });
});
