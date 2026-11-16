import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import NewPackagingPage from './page';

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
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe('NewPackagingPage (fix-admin-create-stale-confirm)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('resets dialog and form state after successful creation (no stale confirmation dialog or fields)', async () => {
    let resolvePost: (value: unknown) => void = () => {};
    mockedAxios.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );

    render(<NewPackagingPage />);

    await waitFor(() => expect(screen.getByLabelText('Nome *')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Caixa Padrão' } });
    fireEvent.change(screen.getByLabelText('Altura *'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Largura *'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Comprimento *'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText(/Peso máximo \(caixa \+ itens\)/), { target: { value: '2000' } });
    fireEvent.change(screen.getByLabelText(/Peso da embalagem vazia/), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar embalagem/i }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(screen.getByText('Criar embalagem?')).toBeInTheDocument();

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });
    fireEvent.click(confirmButton);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true } });

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/packaging'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(screen.getByLabelText('Nome *')).toHaveValue('');
  });

  it('ignores a second confirm click while creation is in flight', async () => {
    let resolvePost: (value: unknown) => void = () => {};
    mockedAxios.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );

    render(<NewPackagingPage />);

    await waitFor(() => expect(screen.getByLabelText('Nome *')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Caixa Extra' } });
    fireEvent.change(screen.getByLabelText('Altura *'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Largura *'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Comprimento *'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText(/Peso máximo \(caixa \+ itens\)/), { target: { value: '2000' } });
    fireEvent.change(screen.getByLabelText(/Peso da embalagem vazia/), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar embalagem/i }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true } });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/packaging'));
  });
});
