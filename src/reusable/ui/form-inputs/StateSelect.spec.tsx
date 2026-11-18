import '@testing-library/jest-dom';
import React, { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { StateSelect } from './StateSelect';

function Controlled({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="uf">Estado</label>
      <StateSelect id="uf" value={value} onChange={setValue} />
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

  it('stays an editable <select> with a value already chosen (a CEP suggestion never locks it)', () => {
    render(<Controlled initial="SP" />);
    const field = screen.getByLabelText('Estado');

    expect(field.tagName).toBe('SELECT');
    expect(field).not.toHaveAttribute('readonly');
    expect(field).toHaveValue('SP');
    fireEvent.change(field, { target: { value: 'RJ' } });
    expect(screen.getByTestId('value')).toHaveTextContent('RJ');
  });
});
