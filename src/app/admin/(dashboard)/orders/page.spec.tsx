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

describe('/admin/orders — NF-e pendente filter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('queries pendingNfe=1 and shows the fiscal document state column when checked', async () => {
    mockedAxios.get.mockImplementation(async (_url, config) => {
      const params = (config as { params?: Record<string, unknown> })?.params ?? {};
      if (params.pendingNfe === '1') {
        return {
          data: {
            data: [
              { ...sampleOrders[0], id: 'ord-none', nfeState: 'NONE' },
              { ...sampleOrders[1], id: 'ord-proc', nfeState: 'PROCESSING' },
              { ...sampleOrders[1], id: 'ord-err', nfeState: 'ERROR' },
            ],
            total: 3,
          },
        };
      }
      return { data: { data: sampleOrders, total: 2 } };
    });

    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());

    const pendingCheckbox = screen.getByLabelText(/NF-e pendente/i);
    fireEvent.click(pendingCheckbox);

    await waitFor(() => {
      expect(mockedAxios.get).toHaveBeenCalledWith(
        '/api/admin/orders',
        expect.objectContaining({ params: expect.objectContaining({ pendingNfe: '1' }) }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Sem nota')).toBeInTheDocument();
      expect(screen.getByText('Processando')).toBeInTheDocument();
      expect(screen.getByText('Erro na emissão')).toBeInTheDocument();
    });
  });

  it('unchecks Pronto para despachar when NF-e pendente is toggled on', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: sampleOrders, total: 2 } });

    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());

    const readyCheckbox = screen.getByLabelText(/Pronto para despachar/i);
    const pendingCheckbox = screen.getByLabelText(/NF-e pendente/i);

    fireEvent.click(readyCheckbox);
    expect(readyCheckbox).toBeChecked();

    fireEvent.click(pendingCheckbox);
    expect(pendingCheckbox).toBeChecked();
    expect(readyCheckbox).not.toBeChecked();
  });

  it('ignores stale out-of-order responses when toggling filters', async () => {
    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;

    mockedAxios.get
      .mockResolvedValueOnce({ data: { data: sampleOrders, total: 2 } })
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(1));

    const pendingCheckbox = screen.getByLabelText(/NF-e pendente/i);
    fireEvent.click(pendingCheckbox);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(2));

    fireEvent.click(pendingCheckbox);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(3));

    resolveSecond({
      data: { data: [{ ...sampleOrders[0], id: 'ord-fresh' }], total: 1 },
    });
    await waitFor(() => expect(screen.getByText('ord-fresh')).toBeInTheDocument());

    resolveFirst({
      data: { data: [{ ...sampleOrders[0], id: 'ord-stale', nfeState: 'NONE' }], total: 1 },
    });
    await waitFor(() => expect(screen.queryByText('ord-stale')).not.toBeInTheDocument());
    expect(screen.getByText('ord-fresh')).toBeInTheDocument();
  });
});

describe('/admin/orders below the md breakpoint', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({ data: { data: sampleOrders, total: 2 } });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('max-width'),
        media: query,
        onchange: null,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }),
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: originalMatchMedia });
  });

  it('shows each order as a card that opens the order, with no table', async () => {
    render(<OrdersListPage />);

    expect(await screen.findByText('Cliente Um')).toBeInTheDocument();
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining(['/admin/orders/ord-1', '/admin/orders/ord-2']));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
