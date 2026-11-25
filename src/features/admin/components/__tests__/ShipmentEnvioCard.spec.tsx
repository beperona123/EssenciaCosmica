import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import axios from 'axios';
import { appToast } from '@/lib/toast';
import { ShipmentEnvioCard, type ShipmentView } from '../ShipmentEnvioCard';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('@/lib/toast', () => ({
  appToast: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  },
}));

// Radix Select needs these in jsdom.
beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

const PACKAGING_OPTIONS = [
  { id: 'box-1', name: 'Caixa P', innerHeightMm: 100, innerWidthMm: 100, innerLengthMm: 100, maxWeightGrams: 2000, isActive: true },
  { id: 'box-2', name: 'Caixa M', innerHeightMm: 150, innerWidthMm: 150, innerLengthMm: 250, maxWeightGrams: 5000, isActive: true },
];

function shipment(overrides: Partial<ShipmentView> = {}): ShipmentView {
  return {
    id: 'shipment-1',
    status: 'DRAFT',
    trackingCode: null,
    trackingUrl: null,
    labelUrl: null,
    packagingConfirmedAt: null,
    superfreteOrderId: null,
    packages: [
      {
        id: 'pkg-1',
        packagingOptionId: 'box-1',
        weightGrams: 500,
        heightMm: 100,
        widthMm: 100,
        lengthMm: 100,
        contentsJson: [{ productId: 'prod-12345678', quantity: 2 }],
      },
    ],
    ...overrides,
  };
}

describe('ShipmentEnvioCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({ data: { data: PACKAGING_OPTIONS } });
  });

  it("shows a package's assigned packaging option name, or 'Personalizado' when overridden", async () => {
    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({
          packages: [
            shipment().packages[0],
            { id: 'pkg-2', packagingOptionId: null, weightGrams: 400, heightMm: 90, widthMm: 90, lengthMm: 90, contentsJson: null },
          ],
        })}
        blockedReason={null}
        onShipmentChange={jest.fn()} onReload={jest.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText('Caixa P')).toBeInTheDocument());
    expect(screen.getByText('Personalizado')).toBeInTheDocument();
  });

  // Real-app QA 2026-10-19: package contents read "1x afbb8369".
  it("names a package's contents by product, keeping the short id only for an unknown product", async () => {
    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({
          packages: [{ ...shipment().packages[0], contentsJson: [{ productId: 'prod-12345678', quantity: 2 }, { productId: 'gone-87654321', quantity: 1 }] }],
        })}
        productNames={{ 'prod-12345678': 'Essência Lua Cheia' }}
        blockedReason={null}
        onShipmentChange={jest.fn()} onReload={jest.fn()}
      />,
    );

    expect(await screen.findByText('2x Essência Lua Cheia, 1x gone-876')).toBeInTheDocument();
  });

  it('reassigns a package to a different catalog box via PATCH, clearing packagingConfirmedAt locally', async () => {
    mockedAxios.patch.mockResolvedValue({
      data: { data: { id: 'pkg-1', packagingOptionId: 'box-2', weightGrams: 580, heightMm: 150, widthMm: 150, lengthMm: 250, contentsJson: [{ productId: 'prod-12345678', quantity: 2 }] } },
    });
    const onShipmentChange = jest.fn();

    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' })}
        blockedReason={null}
        onShipmentChange={onShipmentChange} onReload={jest.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText('Caixa P')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Caixa do catálogo' }));
    fireEvent.click(await screen.findByRole('option', { name: /Caixa M/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(mockedAxios.patch).toHaveBeenCalledWith(
        '/api/admin/shipments/shipment-1/packages/pkg-1',
        { packagingOptionId: 'box-2' },
      ),
    );

    await waitFor(() => {
      const updated = onShipmentChange.mock.calls.at(-1)?.[0] as ShipmentView;
      expect(updated.packagingConfirmedAt).toBeNull();
      expect(updated.packages[0].packagingOptionId).toBe('box-2');
    });
  });

  it('accepts a manual weight/dims override via PATCH', async () => {
    mockedAxios.patch.mockResolvedValue({
      data: { data: { id: 'pkg-1', packagingOptionId: null, weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200, contentsJson: null } },
    });

    render(
      <ShipmentEnvioCard orderId="order-1" shipment={shipment()} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />,
    );

    await waitFor(() => expect(screen.getByText('Caixa P')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Personalizar dimensões' }));
    fireEvent.change(screen.getByLabelText('Peso (g)'), { target: { value: '900' } });
    fireEvent.change(screen.getByLabelText('Altura (mm)'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Largura (mm)'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Comprimento (mm)'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(mockedAxios.patch).toHaveBeenCalledWith(
        '/api/admin/shipments/shipment-1/packages/pkg-1',
        { weightGrams: 900, heightMm: 120, widthMm: 120, lengthMm: 200 },
      ),
    );
  });

  it('stacks the manual dimension fields in one column on a phone', async () => {
    render(
      <ShipmentEnvioCard orderId="order-1" shipment={shipment()} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />,
    );

    await waitFor(() => expect(screen.getByText('Caixa P')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Personalizar dimensões' }));

    const grid = screen.getByLabelText('Peso (g)').parentElement?.parentElement;
    expect(grid).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
    expect(grid).not.toHaveClass('grid-cols-2');
  });

  it('hides "Confirmar embalagem" once already confirmed, and the Despachar button carries no blocked reason', async () => {
    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' })}
        blockedReason={null}
        onShipmentChange={jest.fn()} onReload={jest.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Confirmar embalagem' })).not.toBeInTheDocument();
    expect(screen.queryByText('Confirme a embalagem antes de despachar.')).not.toBeInTheDocument();
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
  });

  it('shows "Confirmar embalagem" and blocks Despachar with a visible reason when unconfirmed', async () => {
    render(
      <ShipmentEnvioCard orderId="order-1" shipment={shipment({ packagingConfirmedAt: null })} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />,
    );

    expect(screen.getByRole('button', { name: 'Confirmar embalagem' })).toBeInTheDocument();
    expect(screen.getByText('Confirme a embalagem antes de despachar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Despachar' })).toBeDisabled();
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
  });

  it.each(['LABEL_PURCHASED', 'PRINTED', 'POSTED', 'CANCELLED'] as const)(
    'offers neither "Editar" nor "Confirmar embalagem" once the shipment is %s, even with no label of its own',
    async (status) => {
      render(
        <ShipmentEnvioCard
          orderId="order-1"
          shipment={shipment({ status, superfreteOrderId: null, packagingConfirmedAt: null })}
          blockedReason={null}
          onShipmentChange={jest.fn()} onReload={jest.fn()}
        />,
      );

      expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Confirmar embalagem' })).not.toBeInTheDocument();
      await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    },
  );

  it('offers "Editar" and "Confirmar embalagem" while the shipment is open with no label', async () => {
    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ status: 'QUOTE_LOCKED', superfreteOrderId: null, packagingConfirmedAt: null })}
        blockedReason={null}
        onShipmentChange={jest.fn()} onReload={jest.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar embalagem' })).toBeInTheDocument();
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
  });

  it('refetches the packaging option list each time the picker is opened, not only once on mount', async () => {
    render(
      <ShipmentEnvioCard orderId="order-1" shipment={shipment()} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />,
    );
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(3));

    expect(mockedAxios.get).toHaveBeenCalledWith('/api/admin/packaging');
  });

  it('confirms packaging via POST, updating local state so Despachar unblocks', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { data: { packagingConfirmedAt: '2026-02-02T00:00:00.000Z', packagingConfirmedByUserId: 'admin-1' } },
    });
    const onShipmentChange = jest.fn();

    render(
      <ShipmentEnvioCard orderId="order-1" shipment={shipment({ packagingConfirmedAt: null })} blockedReason={null} onShipmentChange={onShipmentChange} onReload={jest.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar embalagem' }));

    await waitFor(() => expect(mockedAxios.post).toHaveBeenCalledWith('/api/admin/shipments/shipment-1/confirm-packaging'));
    await waitFor(() => {
      const updated = onShipmentChange.mock.calls.at(-1)?.[0] as ShipmentView;
      expect(updated.packagingConfirmedAt).toBeTruthy();
    });
  });

  it('shows result message with credits link and operator task link on dispatch failure, never raw error code', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        data: [
          {
            shipmentId: 'shipment-1',
            ok: false,
            error: 'WALLET_LOW_BALANCE',
            message: 'Saldo insuficiente na carteira SuperFrete (disponível: R$ 10.00; custo estimado: R$ 50.00). Recarregue a carteira para prosseguir com o despacho.',
            actionUrl: 'https://sandbox.superfrete.com/#/account/credits',
            taskId: 'task-123',
          },
        ],
      },
    });

    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' })}
        blockedReason={null}
        onShipmentChange={jest.fn()} onReload={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Despachar' }));

    await waitFor(() => {
      expect(appToast.error).toHaveBeenCalled();
    });

    const errorArg = (appToast.error as jest.Mock).mock.calls[0][0];
    expect(errorArg).not.toBe('Despacho bloqueado: WALLET_LOW_BALANCE.');

    render(<div>{errorArg}</div>);
    expect(screen.getByText(/Saldo insuficiente na carteira SuperFrete/)).toBeInTheDocument();
    const creditsLink = screen.getByRole('link', { name: 'Recarregar carteira' });
    expect(creditsLink).toHaveAttribute('href', 'https://sandbox.superfrete.com/#/account/credits');
    const taskLink = screen.getByRole('link', { name: 'Ver tarefa' });
    expect(taskLink).toHaveAttribute('href', '/admin/tarefas?id=task-123');
  });

  it('shows the plain failure sentence the server wrote, never an error code (fix-dispatch-error-capture)', async () => {
    const sentence = 'A SuperFrete não respondeu. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.';
    mockedAxios.post.mockResolvedValueOnce({
      data: { data: [{ shipmentId: 'shipment-1', ok: false, error: 'SHIPMENT_EXCEPTION', message: sentence, taskId: 'task-9' }] },
    });

    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' })}
        blockedReason={null}
        onShipmentChange={jest.fn()} onReload={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Despachar' }));

    await waitFor(() => {
      expect(appToast.error).toHaveBeenCalled();
    });
    const errorArg = (appToast.error as jest.Mock).mock.calls[0][0];
    render(<div>{errorArg}</div>);
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.queryByText(/SHIPMENT_EXCEPTION/)).not.toBeInTheDocument();
  });

  describe('a label waiting for the SuperFrete confirmation', () => {
    const confirmed = { packagingConfirmedAt: '2026-01-01T00:00:00.000Z' };
    const awaiting = shipment({ ...confirmed, superfreteOrderId: 'sf-1' });

    it('shows the waiting status and only lets the admin check it again', async () => {
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={awaiting} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      expect(screen.getByText('Aguardando confirmação da SuperFrete')).toBeInTheDocument();
      for (const name of ['Despachar', 'Imprimir etiqueta', 'Editar', 'Confirmar embalagem']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole('button', { name: 'Verificar confirmação' }));
      expect(onReload).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    });

    it('checks once and stays disabled while the order is being re-read', async () => {
      let finish!: () => void;
      const onReload = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
      render(<ShipmentEnvioCard orderId="order-1" shipment={awaiting} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      const check = screen.getByRole('button', { name: 'Verificar confirmação' });
      fireEvent.click(check);
      fireEvent.click(check);

      expect(onReload).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /Verificando/ })).toBeDisabled();
      finish();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Verificar confirmação' })).toBeEnabled());
    });

    it('dispatch never marks the label as bought: it re-reads the order', async () => {
      mockedAxios.post.mockResolvedValueOnce({
        data: { data: [{ shipmentId: 'shipment-1', ok: true, awaitingConfirmation: true, trackingCode: null }] },
      });
      const onShipmentChange = jest.fn();
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment(confirmed)} blockedReason={null} onShipmentChange={onShipmentChange} onReload={onReload} />);

      fireEvent.click(screen.getByRole('button', { name: 'Despachar' }));

      await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
      expect(onShipmentChange).not.toHaveBeenCalled();
      expect(appToast.info).toHaveBeenCalledWith('Etiqueta enviada à SuperFrete. Aguardando a confirmação da compra.');
      expect(appToast.success).not.toHaveBeenCalled();
    });

    it('re-reads the order when the dispatch is refused, because an unknown payment outcome keeps the label linked', async () => {
      mockedAxios.post.mockResolvedValueOnce({
        data: { data: [{ shipmentId: 'shipment-1', ok: false, message: 'Não foi possível confirmar o pagamento.' }] },
      });
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment(confirmed)} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      fireEvent.click(screen.getByRole('button', { name: 'Despachar' }));

      await waitFor(() => expect(appToast.error).toHaveBeenCalled());
      expect(onReload).toHaveBeenCalledTimes(1);
    });

    it('re-reads the order when the dispatch request throws', async () => {
      mockedAxios.post.mockRejectedValueOnce(new Error('timeout'));
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment(confirmed)} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      fireEvent.click(screen.getByRole('button', { name: 'Despachar' }));

      await waitFor(() => expect(appToast.error).toHaveBeenCalled());
      expect(onReload).toHaveBeenCalledTimes(1);
    });

    it('a double click on "Despachar" sends one request', async () => {
      let resolve: (value: unknown) => void = () => undefined;
      mockedAxios.post.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment(confirmed)} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />);

      const button = screen.getByRole('button', { name: 'Despachar' });
      fireEvent.click(button);
      fireEvent.click(button);

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      resolve({ data: { data: [{ shipmentId: 'shipment-1', ok: true, trackingCode: 'AA1' }] } });
      await waitFor(() => expect(appToast.success).toHaveBeenCalled());
    });

    it('two clicks in the same tick on "Despachar" send one request (no re-render between them)', async () => {
      let resolve: (value: unknown) => void = () => undefined;
      mockedAxios.post.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment(confirmed)} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />);

      const button = screen.getByRole('button', { name: 'Despachar' });
      await act(async () => {
        button.click();
        button.click();
      });

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      await act(async () => {
        resolve({ data: { data: [{ shipmentId: 'shipment-1', ok: true, trackingCode: 'AA1' }] } });
      });
      await waitFor(() => expect(appToast.success).toHaveBeenCalled());
    });

    it('a dispatch the webhook already confirmed is reported as done', async () => {
      mockedAxios.post.mockResolvedValueOnce({ data: { data: [{ shipmentId: 'shipment-1', ok: true, trackingCode: 'AA1' }] } });
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment(confirmed)} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      fireEvent.click(screen.getByRole('button', { name: 'Despachar' }));

      await waitFor(() => expect(appToast.success).toHaveBeenCalledWith('Envio despachado com sucesso.'));
      expect(onReload).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['Editar', shipment({ ...confirmed, status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-1' })],
      ['Despachar', shipment({ ...confirmed, status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-1' })],
      ['Verificar confirmação', shipment({ ...confirmed, status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-1' })],
    ])('a confirmed label unlocks printing and hides "%s"', async (name, view) => {
      render(<ShipmentEnvioCard orderId="order-1" shipment={view} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />);

      expect(screen.getByText('Etiqueta comprada')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Imprimir etiqueta' })).toBeEnabled();
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    });
  });

  it('printLabel checks ok: on false shows result message as error, leaves status unchanged, and shows no success toast', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        data: {
          shipmentId: 'shipment-1',
          ok: false,
          error: 'PRINT_FAILED',
          message: 'Falha ao imprimir etiqueta na SuperFrete.',
        },
      },
    });
    const onShipmentChange = jest.fn();

    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ status: 'LABEL_PURCHASED', labelUrl: null })}
        blockedReason={null}
        onShipmentChange={onShipmentChange} onReload={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir etiqueta' }));

    await waitFor(() => {
      expect(mockedAxios.post).toHaveBeenCalledWith('/api/admin/shipments/shipment-1/print');
    });

    expect(appToast.success).not.toHaveBeenCalled();
    expect(onShipmentChange).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'PRINTED' }));
    expect(appToast.error).toHaveBeenCalled();

    const errorArg = (appToast.error as jest.Mock).mock.calls[0][0];
    render(<div>{errorArg}</div>);
    expect(screen.getByText('Falha ao imprimir etiqueta na SuperFrete.')).toBeInTheDocument();
  });

  it('printLabel checks ok: on true shows success toast and updates status to PRINTED', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        data: {
          shipmentId: 'shipment-1',
          ok: true,
          labelUrl: 'https://superfrete.com/label.pdf',
        },
      },
    });
    const onShipmentChange = jest.fn();

    render(
      <ShipmentEnvioCard
        orderId="order-1"
        shipment={shipment({ status: 'LABEL_PURCHASED', labelUrl: null })}
        blockedReason={null}
        onShipmentChange={onShipmentChange} onReload={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir etiqueta' }));

    await waitFor(() => {
      expect(appToast.success).toHaveBeenCalledWith('Etiqueta impressa com sucesso.');
    });
    expect(onShipmentChange).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'PRINTED', labelUrl: 'https://superfrete.com/label.pdf' }),
    );
  });
  describe('printing a label SuperFrete generated by itself', () => {
    const generated = { superfreteOrderId: 'sf-1', packagingConfirmedAt: '2026-01-01T00:00:00.000Z' };
    const printed = { data: { data: { shipmentId: 'shipment-1', ok: true, labelUrl: 'https://superfrete.com/label.pdf' } } };

    it('offers "Imprimir etiqueta" for a PRINTED shipment that has no label file yet', async () => {
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment({ ...generated, status: 'PRINTED', labelUrl: null })} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />);

      expect(screen.getByRole('button', { name: 'Imprimir etiqueta' })).toBeEnabled();
      await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    });

    it.each([
      ['PRINTED with a label file', { status: 'PRINTED', labelUrl: 'https://superfrete.com/label.pdf' }],
      ['POSTED', { status: 'POSTED', labelUrl: null }],
      ['DELIVERED', { status: 'DELIVERED', labelUrl: null }],
    ])('does not offer "Imprimir etiqueta" for %s', async (_name, overrides) => {
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment({ ...generated, ...overrides })} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />);

      expect(screen.queryByRole('button', { name: 'Imprimir etiqueta' })).not.toBeInTheDocument();
      await waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
    });

    it('printing a PRINTED shipment stores the label file and keeps the status', async () => {
      mockedAxios.post.mockResolvedValueOnce(printed);
      const onShipmentChange = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment({ ...generated, status: 'PRINTED', labelUrl: null })} blockedReason={null} onShipmentChange={onShipmentChange} onReload={jest.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: 'Imprimir etiqueta' }));

      await waitFor(() => expect(appToast.success).toHaveBeenCalledWith('Etiqueta impressa com sucesso.'));
      expect(onShipmentChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'PRINTED', labelUrl: 'https://superfrete.com/label.pdf' }));
    });

    it('re-reads the order after printing, so a status the server moved on meanwhile is not overwritten', async () => {
      mockedAxios.post.mockResolvedValueOnce(printed);
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment({ ...generated, status: 'LABEL_PURCHASED' })} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      fireEvent.click(screen.getByRole('button', { name: 'Imprimir etiqueta' }));

      await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    });

    it.each([
      ['SuperFrete refuses the print', () => mockedAxios.post.mockResolvedValueOnce({ data: { data: { shipmentId: 'shipment-1', ok: false, error: 'PRINT_FAILED', message: 'Falha ao imprimir etiqueta na SuperFrete.' } } })],
      ['the request throws', () => mockedAxios.post.mockRejectedValueOnce(new Error('network'))],
    ])('re-reads the order exactly once when %s, because the label may have changed server-side', async (_outcome, arrange) => {
      arrange();
      const onReload = jest.fn();
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment({ ...generated, status: 'LABEL_PURCHASED' })} blockedReason={null} onShipmentChange={jest.fn()} onReload={onReload} />);

      fireEvent.click(screen.getByRole('button', { name: 'Imprimir etiqueta' }));

      await waitFor(() => expect(appToast.error).toHaveBeenCalled());
      await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    });

    it('two clicks in the same tick on "Imprimir etiqueta" send one request', async () => {
      let resolve: (value: unknown) => void = () => undefined;
      mockedAxios.post.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      render(<ShipmentEnvioCard orderId="order-1" shipment={shipment({ ...generated, status: 'PRINTED', labelUrl: null })} blockedReason={null} onShipmentChange={jest.fn()} onReload={jest.fn()} />);

      const button = screen.getByRole('button', { name: 'Imprimir etiqueta' });
      await act(async () => {
        button.click();
        button.click();
      });

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      await act(async () => { resolve(printed); });
      await waitFor(() => expect(appToast.success).toHaveBeenCalled());
    });
  });
});
