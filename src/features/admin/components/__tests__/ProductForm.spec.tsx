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
  fireEvent.change(screen.getByLabelText('Peso total da embalagem do produto (g) *'), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Altura total (mm) *'), { target: { value: '110' } });
  fireEvent.change(screen.getByLabelText('Largura total (mm) *'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('Comprimento total (mm) *'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('NCM *'), { target: { value: '33030010' } });
  fireEvent.change(screen.getByLabelText('CFOP *'), { target: { value: '5102' } });
  fireEvent.change(screen.getByLabelText('Origem (ICMS) *'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Unidade comercial *'), { target: { value: 'UN' } });
};

describe('ProductForm — Envio e Fiscal section', () => {
  it('renders the eight physical/fiscal inputs with clear labels', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    for (const label of [
      'Peso total da embalagem do produto (g) *',
      'Altura total (mm) *',
      'Largura total (mm) *',
      'Comprimento total (mm) *',
      'NCM *',
      'CFOP *',
      'Origem (ICMS) *',
      'Unidade comercial *',
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it('does not render tarotCard or fragrance inputs', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.queryByLabelText(/Tarot Card/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Fragrance/i)).not.toBeInTheDocument();
  });

  it('filters out non-digits in digit-only numeric and code fields', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    const weight = screen.getByLabelText('Peso total da embalagem do produto (g) *');
    fireEvent.change(weight, { target: { value: '1a 2 b 3' } });
    expect(weight).toHaveValue('123');

    const ncm = screen.getByLabelText('NCM *');
    fireEvent.change(ncm, { target: { value: '33.03-0010 abc' } });
    expect(ncm).toHaveValue('33030010');

    const cfop = screen.getByLabelText('CFOP *');
    fireEvent.change(cfop, { target: { value: '5 1 0 2 x' } });
    expect(cfop).toHaveValue('5102');
  });

  it('renders help popover triggers for NCM, CFOP, origem, and unidade comercial', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getByRole('button', { name: /ajuda ncm/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ajuda cfop/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ajuda origem/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ajuda unidade comercial/i })).toBeInTheDocument();
  });

  it('renders unit suffixes for weight and dimensions', () => {
    render(<ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />);
    expect(screen.getByText('g', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getAllByText('mm', { selector: 'span' }).length).toBeGreaterThanOrEqual(3);
  });

  it('blocks save while the section is empty', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} />);
    fillDescriptive();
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
    fireEvent.change(screen.getByLabelText('CFOP *'), { target: { value: '999' } });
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
    expect(screen.getByLabelText('Peso total da embalagem do produto (g) *')).toHaveValue('250');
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
    render(
      <ProductForm
        categories={CATEGORIES}
        onSubmit={onSubmit}
        initialData={{ categoryId: 'cat-oleo', originCode: '0' }}
      />,
    );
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
      render(
        <ProductForm
          categories={CATEGORIES}
          onSubmit={onSubmit}
          initialData={{ categoryId: 'cat-oleo', originCode: '0' }}
        />,
      );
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
    render(
      <ProductForm
        categories={CATEGORIES}
        onSubmit={onSubmit}
        initialData={{ categoryId: 'cat-oleo', originCode: '0' }}
      />,
    );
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
    const options = nativeOptions(container).filter((o) => o.value === 'cat-x');
    expect(options).toEqual([{ value: 'cat-x', label: 'Categoria X' }]);
  });

  it('submits the selected categoryId', async () => {
    const onSubmit = jest.fn();
    render(
      <ProductForm
        categories={CATEGORIES}
        onSubmit={onSubmit}
        initialData={{ categoryId: 'cat-blend', originCode: '0' }}
      />,
    );
    fillDescriptive();
    fillPhysicalFiscal();
    fillMandatoryDescriptive();

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].categoryId).toBe('cat-blend');
  });

  it('blocks save when no category is selected', async () => {
    const onSubmit = jest.fn();
    render(<ProductForm categories={CATEGORIES} onSubmit={onSubmit} initialData={{ originCode: '0' }} />);
    fillDescriptive();
    fillPhysicalFiscal();
    fillMandatoryDescriptive();

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(screen.getByText('Categoria é obrigatória')).toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('ProductForm — origem select', () => {
  const nativeOptions = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('select option')).map((o) => ({
      value: (o as HTMLOptionElement).value,
      label: o.textContent,
    }));

  it('offers all 9 origins (0-8) with descriptive names', () => {
    const { container } = render(
      <ProductForm categories={CATEGORIES} onSubmit={jest.fn()} />,
    );
    const options = nativeOptions(container).filter((o) =>
      ['0', '1', '2', '3', '4', '5', '6', '7', '8'].includes(o.value),
    );
    expect(options).toHaveLength(9);
    expect(options[0]).toEqual({ value: '0', label: '0 - Nacional' });
    expect(options[8]).toEqual({ value: '8', label: '8 - Nacional (Importação > 70%)' });
  });
});
