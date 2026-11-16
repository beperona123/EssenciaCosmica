import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NewProductPage from './page';
import { createAdminProduct } from '@/features/admin/hooks/useAdminProducts';
import { fetchAdminCategories } from '@/features/admin/hooks/useAdminCategories';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
}));

jest.mock('@/lib/toast', () => ({
  appToast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/features/admin/hooks/useAdminProducts', () => ({
  createAdminProduct: jest.fn(),
}));

jest.mock('@/features/admin/hooks/useAdminCategories', () => ({
  fetchAdminCategories: jest.fn(),
}));

jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
  };
});

const mockedCreateAdminProduct = createAdminProduct as jest.Mock;
const mockedFetchAdminCategories = fetchAdminCategories as jest.Mock;

beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

const CATEGORIES = [
  { id: 'cat-oleo', name: 'Óleo', isActive: true, sortOrder: 0, createdAt: '', updatedAt: '' },
];

const fillForm = async (container: HTMLElement) => {
  // Descriptive
  fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Óleo da Estrela' } });
  fireEvent.change(screen.getByLabelText('Descrição *'), { target: { value: 'Um óleo essencial.' } });

  // Category: set the hidden native select mirrored by Radix
  const nativeSelect = container.querySelector('select');
  if (nativeSelect) {
    fireEvent.change(nativeSelect, { target: { value: 'cat-oleo' } });
  }

  // Physical/Fiscal
  fireEvent.change(screen.getByLabelText('Peso total da embalagem do produto (g) *'), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Altura (mm) *'), { target: { value: '110' } });
  fireEvent.change(screen.getByLabelText('Largura (mm) *'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('Comprimento (mm) *'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('NCM *'), { target: { value: '33030010' } });
  fireEvent.change(screen.getByLabelText('CFOP *'), { target: { value: '5102' } });
  // Origem is a Radix Select (a combobox, not an input): open it and pick the option.
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox', { name: 'Origem (ICMS) *' }));
  await user.click(await screen.findByRole('option', { name: '0 - Nacional' }));
  fireEvent.change(screen.getByLabelText('Unidade comercial *'), { target: { value: 'UN' } });

  // Mandatory descriptive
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

describe('NewProductPage (fix-admin-create-stale-confirm)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedFetchAdminCategories.mockResolvedValue(CATEGORIES);
  });

  it('resets dialog and form state after successful creation (no stale confirmation dialog or fields)', async () => {
    let resolveCreate: (value: unknown) => void = () => {};
    mockedCreateAdminProduct.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { container } = render(<NewProductPage />);

    // Wait for categories to load and form to render
    await waitFor(() => expect(screen.getByLabelText('Nome *')).toBeInTheDocument());

    await fillForm(container);

    fireEvent.click(screen.getByRole('button', { name: /salvar produto/i }));

    // Confirm dialog must appear
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(screen.getByText('Criar produto?')).toBeInTheDocument();

    // Confirm creation
    const confirmButton = screen.getByRole('button', { name: /confirmar/i });
    fireEvent.click(confirmButton);

    expect(mockedCreateAdminProduct).toHaveBeenCalledTimes(1);

    // Resolve the creation
    resolveCreate({ id: 'prod-1', name: 'Óleo da Estrela' });

    // After success, router navigates
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/products'));

    // Dialog must be dismissed
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Form inputs must be cleared / reset
    expect(screen.getByLabelText('Nome *')).toHaveValue('');
  });

  it('ignores a second confirm click while creation is in flight', async () => {
    let resolveCreate: (value: unknown) => void = () => {};
    mockedCreateAdminProduct.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { container } = render(<NewProductPage />);

    await waitFor(() => expect(screen.getByLabelText('Nome *')).toBeInTheDocument());

    await fillForm(container);

    fireEvent.click(screen.getByRole('button', { name: /salvar produto/i }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });

    // Click confirm twice rapidly
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    // Only one request should be sent
    expect(mockedCreateAdminProduct).toHaveBeenCalledTimes(1);

    resolveCreate({ id: 'prod-1' });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/products'));
  });
});
