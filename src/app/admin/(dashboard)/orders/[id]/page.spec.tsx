import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import OrderDetailPage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'order-1' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/admin/orders/order-1',
  useSearchParams: () => new URLSearchParams(),
}));

const mockedAxios = axios as unknown as { get: jest.Mock; patch: jest.Mock };

// Radix Select needs these in jsdom.
beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    userId: 'user-1',
    status: 'PAYMENT_APPROVED',
    subtotal: 100,
    shipping: 20,
    discount: 0,
    total: 120,
    createdAt: '2026-10-01T00:00:00.000Z',
    orderItems: [],
    user: { id: 'user-1', name: 'Maria Silva', email: 'maria@example.com' },
    promotions: [],
    statusHistory: [],
    fiscalDocument: null,
    shipment: null,
    openTasks: [],
    ...overrides,
  };
}

describe('/admin/orders/[id] — Nota Fiscal card', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  it('offers "Emitir NF-e" when the order has no document', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: order() } });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Emitir NF-e' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma NF-e emitida para este pedido.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reemitir' })).not.toBeInTheDocument();
  });

  it('offers "Reemitir" after an emission error', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { data: order({ fiscalDocument: { status: 'ERROR', chave: null, xmlUrl: null, danfeUrl: null } }) },
    });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Reemitir' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Emitir NF-e' })).not.toBeInTheDocument();
  });

  it('reloads the order after moving it to Separando Pedido, so the NF-e that separation requested shows up', async () => {
    let separated = false;
    const detailReads = () => mockedAxios.get.mock.calls.filter(([url]) => url === '/api/admin/orders/order-1').length;
    mockedAxios.get.mockImplementation(async (url: string) =>
      url === '/api/admin/orders/order-1'
        ? {
            data: {
              data: separated
                ? order({ status: 'SEPARATING', fiscalDocument: { status: 'PROCESSING', chave: null, xmlUrl: null, danfeUrl: null } })
                : order(),
            },
          }
        : { data: { data: [] } },
    );
    mockedAxios.patch.mockImplementation(async () => {
      separated = true;
      return { data: { data: { status: 'SEPARATING' } } };
    });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Emitir NF-e' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Separando Pedido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(mockedAxios.patch).toHaveBeenCalledWith('/api/admin/orders/order-1', { status: 'SEPARATING' }));
    expect(await screen.findByText('Processando')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Emitir NF-e' })).not.toBeInTheDocument();
    expect(detailReads()).toBe(2);
  });
});
