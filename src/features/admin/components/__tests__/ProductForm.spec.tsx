import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProductForm } from '../ProductForm';

/** Active categories as `ActiveCategoryGuard` hands them to the form (fetched from the API). */
const CATEGORIES = [
  { id: 'cat-oleo', name: 'Óleo' },
  { id: 'cat-blend', name: 'Blend' },
];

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

/** Fills the ten descriptive fields mandatory from `product-content-completeness` onward. */
const fillMandatoryDescriptive = () => {
  fireEvent.change(screen.getByLabelText(/Composição \(PT\)/), {
    target: { value: 'Óleo essencial de lavanda, óleo de coco fracionado.' },
  });
  fireEvent.change(screen.getByLabelText(/^Volume/), { target: { value: '30ml' } });
  fireEvent.change(screen.getByLabelText(/Peso líquido/), { target: { value: '50g' } });
  fireEvent.change(screen.getByLabelText(/Modo de uso/), {
    target: { value: 'Aplique algumas gotas nos pulsos antes de dormir.' },
  });
  fireEvent.change(screen.getAllByLabelText(/Nome da nota/)[0], { target: { value: 'Lavanda' } });
  fireEvent.change(screen.getAllByLabelText(/Descrição da nota/)[0], { target: { value: 'Calmante.' } });
  fireEvent.change(screen.getByLabelText(/Ritual — antes/i), { target: { value: 'Antes de aplicar,' } });
  fireEvent.change(screen.getByLabelText(/Ritual — frase/i), { target: { value: 'respire fundo.' } });
  fireEvent.change(screen.getByLabelText(/Ritual — complemento/i), { target: { value: 'Que seja.' } });
  fireEvent.change(screen.getByLabelText(/Precauções/), { target: { value: 'Evite os olhos.' } });
  fireEvent.change(screen.getByLabelText(/Composição \(INCI\)/), { target: { value: 'Lavandula oil' } });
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
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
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
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} />);
    fillDescriptive();
    // categoryId via the Select is left unset too, but the point here is the new group
    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));
    await waitFor(() => {
      expect(screen.getAllByText('Deve ser um número inteiro positivo').length).toBeGreaterThan(0);
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('blocks save when NCM / CFOP / origem are malformed', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} />);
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
        categories={CATEGORIES}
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

describe('ProductForm — new descriptive fields (D6)', () => {
  it('relabels ritualGuidance and ingredients to signal their storefront meaning', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getByLabelText(/Modo de uso/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Composição \(PT\)/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Ritual Guidance')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ingredientes')).not.toBeInTheDocument();
  });

  it('renders the three ritual-part fields, precautions, and composition-INCI', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getByLabelText(/Ritual — antes/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Ritual — frase/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Ritual — complemento/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Precauções/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Composição \(INCI\)/)).toBeInTheDocument();
  });

  it('renders a repeatable aroma-note row and can add another', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getAllByLabelText(/Nome da nota/)).toHaveLength(1);
    expect(screen.getAllByLabelText(/Descrição da nota/)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /adicionar nota/i }));
    expect(screen.getAllByLabelText(/Nome da nota/)).toHaveLength(2);
    expect(screen.getAllByLabelText(/Descrição da nota/)).toHaveLength(2);
  });

  it('submits all nine mandatory descriptive fields', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} initialData={{ categoryId: 'cat-oleo' }} />);
    fillDescriptive();
    fillPhysicalFiscal();
    fillMandatoryDescriptive();

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const submitted = onSubmit.mock.calls[0][0];
    expect(submitted.aromaNotesJson).toEqual([{ name: 'Lavanda', description: 'Calmante.' }]);
    expect(submitted.ritualPrePhrase).toBe('Antes de aplicar,');
    expect(submitted.ritualPhrase).toBe('respire fundo.');
    expect(submitted.ritualComplementaryText).toBe('Que seja.');
    expect(submitted.precautions).toBe('Evite os olhos.');
    expect(submitted.compositionInci).toBe('Lavandula oil');
    expect(submitted.ingredients).toContain('lavanda');
    expect(submitted.volume).toBe('30ml');
    expect(submitted.netWeight).toBe('50g');
    expect(submitted.ritualGuidance).toContain('pulsos');
  });
});

describe('ProductForm — mandatory descriptive fields are required (product-content-completeness)', () => {
  const REQUIRED_TEXT_FIELD_LABELS = [
    ['Composição (PT)', /Composição \(PT\)/],
    ['Volume', /^Volume/],
    ['Peso líquido', /Peso líquido/],
    ['Modo de uso', /Modo de uso/],
    ['Ritual — antes da frase', /Ritual — antes/i],
    ['Ritual — frase', /Ritual — frase/i],
    ['Ritual — complemento', /Ritual — complemento/i],
    ['Precauções', /Precauções/],
    ['Composição (INCI)', /Composição \(INCI\)/],
  ] as const;

  it.each(REQUIRED_TEXT_FIELD_LABELS)('renders the %s label with a required marker', (_label, matcher) => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getByText(matcher).textContent).toMatch(/\*/);
  });

  it('renders the "Notas de aroma" legend with a required marker', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getByText(/Notas de aroma/).textContent).toMatch(/\*/);
  });

  it.each(REQUIRED_TEXT_FIELD_LABELS)(
    'blocks save and does not call onSubmit when %s is left blank',
    async (_label, matcher) => {
      const onSubmit = jest.fn();
      render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} initialData={{ categoryId: 'cat-oleo' }} />);
      fillDescriptive();
      fillPhysicalFiscal();
      fillMandatoryDescriptive();
      fireEvent.change(screen.getByLabelText(matcher), { target: { value: '' } });

      fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

      await waitFor(() => {
        expect(screen.getAllByText(/obrigatóri[oa]/i).length).toBeGreaterThan(0);
      });
      expect(onSubmit).not.toHaveBeenCalled();
    },
  );

  it('blocks save and does not call onSubmit when the only aroma-note row is left blank', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} initialData={{ categoryId: 'cat-oleo' }} />);
    fillDescriptive();
    fillPhysicalFiscal();
    fillMandatoryDescriptive();
    fireEvent.change(screen.getAllByLabelText(/Nome da nota/)[0], { target: { value: '' } });
    fireEvent.change(screen.getAllByLabelText(/Descrição da nota/)[0], { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/obrigatóri[oa]/i).length).toBeGreaterThan(0);
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('ProductForm — category select (product-categories)', () => {
  /** Radix Select mirrors its items into a hidden native <select> for form semantics. */
  const nativeOptions = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('select option')).map((o) => ({
      value: (o as HTMLOptionElement).value,
      label: o.textContent,
    }));

  it('offers exactly the categories it is given, keyed by id — not a hardcoded list', () => {
    const { container } = render(
      <ProductForm categories={[{ id: 'cat-x', name: 'Categoria X' }]} onSubmit={jest.fn()} />,
    );
    const options = nativeOptions(container).filter((o) => o.value !== '');
    expect(options).toEqual([{ value: 'cat-x', label: 'Categoria X' }]);
  });

  it('submits the selected categoryId', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} initialData={{ categoryId: 'cat-blend' }} />);
    fillDescriptive();
    fillPhysicalFiscal();
    fillMandatoryDescriptive();

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].categoryId).toBe('cat-blend');
  });

  it('blocks save when no category is selected', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} />);
    fillDescriptive();
    fillPhysicalFiscal();
    fillMandatoryDescriptive();

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(screen.getByText('Categoria é obrigatória')).toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
