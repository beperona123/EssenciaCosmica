import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import axios from 'axios';
import BatchesListPage from './page';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const mockToastError = jest.fn();
const mockToastSuccess = jest.fn();
jest.mock('@/lib/toast', () => ({
  appToast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

const row = (id: string, productName: string, hasOrders: boolean) => ({
  id,
  productId: 'p1',
  productName,
  totalQuantity: 10,
  availableQuantity: 4,
  preSalePrice: null,
  regularPrice: 50,
  launchDate: null,
  status: 'ACTIVE',
  hasOrders,
});

// fix-batch-delete-with-orders-guard: a batch that already has orders is not deletable.
describe('BatchesListPage — delete', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({
      data: { data: [row('b-orders', 'Lote com pedidos', true), row('b-free', 'Lote livre', false)], total: 2 },
    });
  });

  it('hides "Excluir" for a batch that has orders and keeps it for one that has none', async () => {
    render(<BatchesListPage />);
    const withOrders = (await screen.findByText('Lote com pedidos')).closest('tr') as HTMLElement;
    const free = screen.getByText('Lote livre').closest('tr') as HTMLElement;

    expect(within(withOrders).queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();
    expect(within(free).getByRole('button', { name: 'Excluir' })).toBeInTheDocument();
  });

  it('shows the server reason in the toast when the delete is refused', async () => {
    const reason = 'Este lote já tem pedidos e não pode ser excluído. Ele fica no histórico; marque-o como esgotado para tirá-lo da venda.';
    mockedAxios.delete.mockRejectedValueOnce({ response: { status: 409, data: { error: reason, code: 'BATCH_HAS_ORDERS' } } });

    render(<BatchesListPage />);
    const free = (await screen.findByText('Lote livre')).closest('tr') as HTMLElement;
    fireEvent.click(within(free).getByRole('button', { name: 'Excluir' }));
    // Row buttons come first; the confirm dialog is a portal appended last.
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Excluir' })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' }).at(-1) as HTMLElement);

    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith(reason));
    expect(mockToastSuccess).not.toHaveBeenCalled();
    // The row's `hasOrders` was stale (an order landed meanwhile): the list reloads so it is current.
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(2));
  });
});
