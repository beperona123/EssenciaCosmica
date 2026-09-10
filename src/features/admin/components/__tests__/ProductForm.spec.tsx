import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProductForm } from '../ProductForm';

/**
 * `product-physical-and-fiscal-attributes`: the form carries an "Envio e Fiscal"
 * section whose eight fields are all required and shape-validated, and it seeds
 * them from `initialData` on edit.
 */

const fillDescriptive = () => {
  fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Óleo da Estrela' } });
  fireEvent.change(screen.getByLabelText('Tarot Card *'), { target: { value: 'A Estrela' } });
  fireEvent.change(screen.getByLabelText('Descrição *'), { target: { value: 'Um óleo essencial.' } });
};

const fillPhysicalFiscal = () => {
  fireEvent.change(screen.getByLabelText('Peso (g) *'), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Altura (mm) *'), { target: { value: '110' } });
  fireEvent.change(screen.getByLabelText('Largura (mm) *'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('Comprimento (mm) *'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('NCM *'), { target: { value: '33030010' } });
  fireEvent.change(screen.getByLabelText('CFOP *'), { target: { value: '5102' } });
  fireEvent.change(screen.getByLabelText('Origem (ICMS) *'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Unidade comercial *'), { target: { value: 'UN' } });
};

describe('ProductForm — Envio e Fiscal section', () => {
  it('renders the eight physical/fiscal inputs', () => {
    render(<ProductForm onSubmit={jest.fn()} />);
    for (const label of [
      'Peso (g) *',
      'Altura (mm) *',
      'Largura (mm) *',
      'Comprimento (mm) *',
      'NCM *',
      'CFOP *',
      'Origem (ICMS) *',
      'Unidade comercial *',
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it('blocks save while the section is empty', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm onSubmit={onSubmit} />);
    fillDescriptive();
    // category via the Select is left unset too, but the point here is the new group
    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));
    await waitFor(() => {
      expect(screen.getAllByText('Deve ser um número inteiro positivo').length).toBeGreaterThan(0);
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('blocks save when NCM / CFOP / origem are malformed', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm onSubmit={onSubmit} />);
    fillDescriptive();
    fillPhysicalFiscal();
    fireEvent.change(screen.getByLabelText('NCM *'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('CFOP *'), { target: { value: '99999' } });
    fireEvent.change(screen.getByLabelText('Origem (ICMS) *'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));
    await waitFor(() => {
      expect(screen.getByText('NCM deve ter 8 dígitos')).toBeInTheDocument();
    });
    expect(screen.getByText('CFOP deve ter 4 dígitos')).toBeInTheDocument();
    expect(screen.getByText('Origem deve ser um código de 0 a 8')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('seeds the section from initialData on edit', () => {
    render(
      <ProductForm
        onSubmit={jest.fn()}
        initialData={{
          name: 'Editado',
          weightGrams: '250',
          ncm: '33049900',
          unidadeComercial: 'CX',
        }}
      />,
    );
    expect(screen.getByLabelText('Peso (g) *')).toHaveValue('250');
    expect(screen.getByLabelText('NCM *')).toHaveValue('33049900');
    expect(screen.getByLabelText('Unidade comercial *')).toHaveValue('CX');
  });
});
