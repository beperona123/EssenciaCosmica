import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import NewPromotionPage from './page';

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

describe('NewPromotionPage (fix-admin-create-stale-confirm)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({
      data: { data: [] },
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

    render(<NewPromotionPage />);

    await waitFor(() => expect(screen.getByLabelText('Nome *')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Cupom 10 OFF' } });
    fireEvent.change(screen.getByLabelText('Código *'), { target: { value: 'DESC10' } });
    fireEvent.change(screen.getByLabelText(/Valor \*/), { target: { value: '10' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar promoção/i }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(screen.getByText('Criar promoção?')).toBeInTheDocument();

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });
    fireEvent.click(confirmButton);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true } });

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/promotions'));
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

    render(<NewPromotionPage />);

    await waitFor(() => expect(screen.getByLabelText('Nome *')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Cupom 20 OFF' } });
    fireEvent.change(screen.getByLabelText('Código *'), { target: { value: 'DESC20' } });
    fireEvent.change(screen.getByLabelText(/Valor \*/), { target: { value: '20' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar promoção/i }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

    const confirmButton = screen.getByRole('button', { name: /confirmar/i });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true } });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/admin/promotions'));
  });
});
