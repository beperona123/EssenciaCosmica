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

  /** Opens the ready-to-dispatch list, selects both orders and clicks "Despachar selecionados". */
  async function dispatchBoth() {
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText(/Pronto para despachar/i));
    await waitFor(() => expect(screen.getByLabelText('Selecionar pedido ord-1')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-1'));
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-2'));
    fireEvent.click(screen.getByRole('button', { name: /Despachar selecionados \(2\)/ }));
    await waitFor(() => expect(mockedAxios.post).toHaveBeenCalled());
  }

  it('counts confirmed and waiting labels separately when the whole batch went through', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: { data: [{ shipmentId: 'ship-1', ok: true }, { shipmentId: 'ship-2', ok: true, awaitingConfirmation: true }] },
    });

    await dispatchBoth();

    await waitFor(() => expect(appToast.info).toHaveBeenCalledWith(
      '1 envio(s) despachado(s). 1 etiqueta(s) enviada(s) à SuperFrete, aguardando a confirmação da compra.',
    ));
    expect(appToast.success).not.toHaveBeenCalled();
  });

  it('does not count a waiting label as dispatched in the blocked-orders toast', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        data: [
          { shipmentId: 'ship-1', ok: true, awaitingConfirmation: true },
          { shipmentId: 'ship-2', ok: false, error: 'WALLET_LOW_BALANCE', message: 'Saldo insuficiente na carteira SuperFrete.' },
        ],
      },
    });

    await dispatchBoth();

    await waitFor(() => expect(appToast.error).toHaveBeenCalled());
    render(<div>{(appToast.error as jest.Mock).mock.calls[0][0]}</div>);
    expect(screen.getByText('1 etiqueta(s) aguardando a confirmação da SuperFrete; os seguintes pedidos ficaram bloqueados:')).toBeInTheDocument();
    expect(screen.queryByText(/despachado\(s\)/)).not.toBeInTheDocument();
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

describe('/admin/orders: Pré-venda worklist', () => {
  const presaleRows = [
    {
      ...sampleOrders[0],
      id: 'ord-waiting',
      shipmentId: undefined,
      readyToDispatch: false,
      nfeState: 'NONE',
      presale: { products: ['Essência Cósmica'], launchDate: '2026-12-20T12:00:00.000Z', launched: false },
    },
    {
      ...sampleOrders[0],
      id: 'ord-launched',
      shipmentId: undefined,
      readyToDispatch: false,
      nfeState: 'PROCESSING',
      presale: { products: ['Essência Cósmica'], launchDate: '2026-11-20T12:00:00.000Z', launched: true },
    },
    {
      ...sampleOrders[1],
      id: 'ord-ready',
      shipmentId: 'ship-ready',
      readyToDispatch: true,
      nfeState: 'AUTHORIZED',
      presale: { products: ['Essência Cósmica'], launchDate: '2026-11-20T12:00:00.000Z', launched: true },
    },
  ];

  const answerPresale = (waitingLaunch = '2026-12-20T12:00:00.000Z') =>
    mockedAxios.get.mockImplementation(async (_url, config) => {
      const params = (config as { params?: Record<string, unknown> })?.params ?? {};
      return params.presale === '1'
        ? {
            data: {
              data: presaleRows.map((row) =>
                row.id === 'ord-waiting' ? { ...row, presale: { ...row.presale, launchDate: waitingLaunch } } : row,
              ),
              total: 3,
            },
          }
        : { data: { data: sampleOrders, total: 2 } };
    });

  beforeEach(() => {
    jest.clearAllMocks();
    answerPresale();
  });

  it('queries presale=1 and shows product, launch date, launch state, NF-e and the ready badge', async () => {
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText(/Pré-venda/i));

    await waitFor(() =>
      expect(mockedAxios.get).toHaveBeenCalledWith(
        '/api/admin/orders',
        expect.objectContaining({ params: expect.objectContaining({ presale: '1' }) }),
      ),
    );
    expect(await screen.findByText('ord-waiting')).toBeInTheDocument();
    expect(screen.getAllByText('Essência Cósmica')).toHaveLength(3);
    expect(screen.getByText('Aguardando lançamento')).toBeInTheDocument();
    expect(screen.getAllByText('Lançado')).toHaveLength(2);
    expect(screen.getByText('20/12/2026')).toBeInTheDocument();
    expect(screen.getByText('Sem nota')).toBeInTheDocument();
    expect(screen.getByText('Processando')).toBeInTheDocument();
    expect(screen.getByText('Autorizada')).toBeInTheDocument();
    // the filter label also reads "Pronto para despachar"; the badge is the second match
    expect(screen.getAllByText('Pronto para despachar')).toHaveLength(2);
  });

  it('shows the launch day in São Paulo time when the launch is late in the evening', async () => {
    // 21:30 on 20/12 in São Paulo is already 21/12 in UTC.
    answerPresale('2026-12-21T00:30:00.000Z');
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText(/Pré-venda/i));

    expect(await screen.findByText('20/12/2026')).toBeInTheDocument();
    expect(screen.queryByText('21/12/2026')).not.toBeInTheDocument();
  });

  it('does not label the previous list rows as pre-sale while the filter loads', async () => {
    render(<OrdersListPage />);
    await screen.findByText('ord-1');
    fireEvent.click(screen.getByLabelText(/Pré-venda/i));

    expect(screen.queryByText('ord-1')).not.toBeInTheDocument();
    expect(screen.queryByText('Aguardando lançamento')).not.toBeInTheDocument();
    expect(await screen.findByText('ord-waiting')).toBeInTheDocument();
  });

  it('lets only ready rows be selected and feeds them to Despachar selecionados', async () => {
    mockedAxios.post.mockResolvedValue({ data: { data: [{ shipmentId: 'ship-ready', ok: true }] } });
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText(/Pré-venda/i));
    await screen.findByText('ord-ready');

    expect(screen.getByLabelText('Selecionar pedido ord-waiting')).toBeDisabled();
    expect(screen.getByLabelText('Selecionar pedido ord-launched')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-ready'));
    fireEvent.click(screen.getByRole('button', { name: /Despachar selecionados \(1\)/ }));

    await waitFor(() =>
      expect(mockedAxios.post).toHaveBeenCalledWith('/api/admin/shipments/dispatch', { shipmentIds: ['ship-ready'] }),
    );
  });

  it('a label still waiting for SuperFrete is not reported as dispatched', async () => {
    mockedAxios.post.mockResolvedValue({ data: { data: [{ shipmentId: 'ship-ready', ok: true, awaitingConfirmation: true }] } });
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText(/Pré-venda/i));
    await screen.findByText('ord-ready');
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-ready'));
    fireEvent.click(screen.getByRole('button', { name: /Despachar selecionados \(1\)/ }));

    await waitFor(() => expect(appToast.info).toHaveBeenCalledWith('1 etiqueta(s) enviada(s) à SuperFrete. Aguardando a confirmação da compra.'));
    expect(appToast.success).not.toHaveBeenCalled();
  });

  it('does not submit twice while a dispatch is pending', async () => {
    let finish!: (v: unknown) => void;
    mockedAxios.post.mockImplementation(() => new Promise((r) => { finish = r; }));
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText(/Pré-venda/i));
    await screen.findByText('ord-ready');
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-ready'));

    const button = screen.getByRole('button', { name: /Despachar selecionados \(1\)/ });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Despachando/ })).toBeDisabled();
    finish({ data: { data: [{ shipmentId: 'ship-ready', ok: true }] } });
    await waitFor(() => expect(appToast.success).toHaveBeenCalled());
  });

  it('clears the selection and goes back to page 1 when a filter is toggled', async () => {
    mockedAxios.get.mockImplementation(async (_url, config) => {
      const params = (config as { params?: Record<string, unknown> })?.params ?? {};
      return params.presale === '1'
        ? { data: { data: presaleRows, total: 60 } }
        : { data: { data: sampleOrders, total: 60 } };
    });
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText(/Pré-venda/i));
    await screen.findByText('ord-ready');
    fireEvent.click(screen.getByLabelText('Selecionar pedido ord-ready'));
    expect(screen.getByRole('button', { name: /Despachar selecionados \(1\)/ })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Pronto para despachar/i, { selector: 'button' }));
    expect(screen.queryByRole('button', { name: /Despachar selecionados/ })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mockedAxios.get).toHaveBeenLastCalledWith(
        '/api/admin/orders',
        expect.objectContaining({ params: expect.objectContaining({ page: 1, readyToDispatch: '1' }) }),
      ),
    );
    expect(mockedAxios.get).not.toHaveBeenLastCalledWith(
      '/api/admin/orders',
      expect.objectContaining({ params: expect.objectContaining({ presale: '1' }) }),
    );
  });

  it('ignores a stale presale response that lands after a newer toggle', async () => {
    let resolveStale!: (v: unknown) => void;
    mockedAxios.get
      .mockResolvedValueOnce({ data: { data: sampleOrders, total: 2 } })
      .mockImplementationOnce(() => new Promise((r) => { resolveStale = r; }))
      .mockResolvedValueOnce({ data: { data: [{ ...sampleOrders[0], id: 'ord-fresh' }], total: 1 } });
    render(<OrdersListPage />);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(1));

    const presaleBox = screen.getByLabelText(/Pré-venda/i);
    fireEvent.click(presaleBox);
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(2));
    fireEvent.click(presaleBox);
    await screen.findByText('ord-fresh');

    resolveStale({ data: { data: presaleRows, total: 3 } });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('ord-waiting')).not.toBeInTheDocument();
    expect(screen.getByText('ord-fresh')).toBeInTheDocument();
  });

  describe('below the md breakpoint', () => {
    const originalMatchMedia = window.matchMedia;
    beforeEach(() => {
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

    it('shows product, launch date, launch state, NF-e and readiness in each card', async () => {
      render(<OrdersListPage />);
      await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
      fireEvent.click(screen.getByLabelText(/Pré-venda/i));
      await screen.findByText('ord-ready');

      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.getAllByText('Produto')).toHaveLength(3);
      expect(screen.getAllByText('Lançamento')).toHaveLength(3);
      expect(screen.getByText('Aguardando lançamento')).toBeInTheDocument();
      expect(screen.getByText('Autorizada')).toBeInTheDocument();
      expect(screen.getAllByText('Pronto para despachar')).toHaveLength(2);
      expect(screen.getByLabelText('Selecionar pedido ord-waiting')).toBeDisabled();
      expect(screen.getByLabelText('Selecionar pedido ord-ready')).not.toBeDisabled();
    });
  });
});
