import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import NewBatchPage from './page';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams('productId=a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'),
}));

jest.mock('@/lib/toast', () => ({
  appToast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
  };
});

beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

const PRODUCTS = [
  { id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', name: 'Óleo da Estrela' },
];

describe('NewBatchPage (fix-admin-create-stale-confirm)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({
      data: { data: PRODUCTS },
    });
  });

  it('resets dialog and form state after successful creation (no stale confirmation dialog or fields)', async () => {
    let resolvePost: (value: unknown) => void = () => {};
    mockedAxios.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );

    render(<NewBatchPage />);

    await waitFor(() => expect(screen.getByLabelText('Quantidade Total *')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Quantidade Total *'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Quantidade Disponível *'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Preço Regular (R$) *'), { target: { value: '89.90' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar lote/i }));

    // Confirm dialog must appear
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(screen.getByText('Criar lote?')).toBeInTheDocument();

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });
    fireEvent.click(confirmButton);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    // Resolve create
    resolvePost({ data: { success: true } });

    // Router navigation called
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/batches'));

    // Dialog must be closed
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Form inputs must be cleared / reset back to defaults
    expect(screen.getByLabelText('Quantidade Total *')).toHaveValue(1);
  });

  it('ignores a second confirm click while creation is in flight', async () => {
    let resolvePost: (value: unknown) => void = () => {};
    mockedAxios.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );

    render(<NewBatchPage />);

    await waitFor(() => expect(screen.getByLabelText('Quantidade Total *')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Quantidade Total *'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Quantidade Disponível *'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Preço Regular (R$) *'), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar lote/i }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });

    // Rapid double click
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true } });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/batches'));
  });
});
