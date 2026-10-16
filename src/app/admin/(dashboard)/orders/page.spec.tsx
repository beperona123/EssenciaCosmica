import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { appToast } from '@/lib/toast';
import OrdersListPage from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/admin/orders',
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/lib/toast', () => ({
  appToast: { error: jest.fn(), info: jest.fn(), success: jest.fn(), warning: jest.fn() },
}));

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

const sampleOrders = [
  {
    id: 'ord-1',
    userId: 'u-1',
    customerName: 'Cliente Um',
    status: 'SEPARATING',
    subtotal: 100,
    shipping: 10,
    discount: 0,
    total: 110,
    createdAt: '2026-10-10T00:00:00.000Z',
    shipmentId: 'ship-1',
    packagingConfirmed: true,
  },
  {
    id: 'ord-2',
    userId: 'u-2',
    customerName: 'Cliente Dois',
    status: 'SEPARATING',
    subtotal: 200,
    shipping: 15,
    discount: 0,
    total: 215,
    createdAt: '2026-10-10T00:00:00.000Z',
    shipmentId: 'ship-2',
    packagingConfirmed: true,
  },
];

describe('/admin/orders — bulk dispatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({
      data: {
        data: sampleOrders,
        total: 2,
      },
    });
  });

  it('lists blocked orders with their messages and links when some shipments are blocked', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        data: [
          { shipmentId: 'ship-1', ok: true, trackingCode: 'SF123' },
          {
            shipmentId: 'ship-2',
            ok: false,
            error: 'WALLET_LOW_BALANCE',
            message: 'Saldo insuficiente na carteira SuperFrete.',
            actionUrl: 'https://sandbox.superfrete.com/#/account/credits',
            taskId: 'task-sf-wallet',
          },
        ],
      },
    });

    render(<OrdersListPage />);

    // Wait for orders to load
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());

    // Turn on "Pronto para despachar" filter
    const readyCheckbox = screen.getByLabelText(/Pronto para despachar/i);
    fireEvent.click(readyCheckbox);

    await waitFor(() => {
      expect(screen.getByLabelText('Selecionar pedido ord-1')).toBeInTheDocument();
    });

    // Select both orders
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-1'));
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-2'));

    // Click "Despachar selecionados"
    const dispatchBtn = screen.getByRole('button', { name: /Despachar selecionados \(2\)/ });
    fireEvent.click(dispatchBtn);

    await waitFor(() => {
      expect(mockedAxios.post).toHaveBeenCalledWith('/api/admin/shipments/dispatch', {
        shipmentIds: ['ship-1', 'ship-2'],
      });
    });

    await waitFor(() => {
      expect(appToast.error).toHaveBeenCalled();
    });

    const errorArg = (appToast.error as jest.Mock).mock.calls[0][0];
    // Must NOT be the old generic text with no reasons
    expect(errorArg).not.toBe('1 de 2 envio(s) despachado(s); os demais ficaram bloqueados.');

    // Render errorArg to inspect its content
    render(<div>{errorArg}</div>);
    expect(screen.getByText(/Pedido ord-2/)).toBeInTheDocument();
    expect(screen.getByText(/Saldo insuficiente na carteira SuperFrete/)).toBeInTheDocument();
    const creditsLink = screen.getByRole('link', { name: 'Recarregar carteira' });
    expect(creditsLink).toHaveAttribute('href', 'https://sandbox.superfrete.com/#/account/credits');
    const taskLink = screen.getByRole('link', { name: 'Ver tarefa' });
    expect(taskLink).toHaveAttribute('href', '/admin/tarefas?id=task-sf-wallet');
  });
});
