import '@testing-library/jest-dom';
import React, { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { StateSelect } from './StateSelect';

function Controlled({ locked = false, initial = '' }: { locked?: boolean; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="uf">Estado</label>
      <StateSelect id="uf" value={value} onChange={setValue} locked={locked} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('StateSelect', () => {
  it('offers exactly the 27 federative units, each as "UF — Nome", after a placeholder', () => {
    render(<Controlled />);
    const select = screen.getByLabelText('Estado');
    const options = within(select).getAllByRole('option');

    expect(options).toHaveLength(28);
    expect(options[0]).toHaveTextContent('Selecione o estado');
    expect(options[0]).toBeDisabled();
    expect(within(select).getByRole('option', { name: 'SP — São Paulo' })).toHaveValue('SP');
    expect(within(select).getByRole('option', { name: 'DF — Distrito Federal' })).toHaveValue('DF');
  });

  it('reports the chosen UF code', () => {
    render(<Controlled />);
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'MG' } });
    expect(screen.getByTestId('value')).toHaveTextContent('MG');
  });

  it('lets the browser autofill it as the address state', () => {
    render(<Controlled />);
    expect(screen.getByLabelText('Estado')).toHaveAttribute('autocomplete', 'address-level1');
  });

  it('when locked by the CEP, shows the state as read-only text that stays readable', () => {
    render(<Controlled locked initial="SP" />);
    const field = screen.getByLabelText('Estado');

    expect(field.tagName).toBe('INPUT');
    expect(field).toHaveAttribute('readonly');
    expect(field).not.toBeDisabled();
    expect(field).toHaveValue('SP — São Paulo');
  });
});
