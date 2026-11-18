import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { PixModal } from '../PixModal';
import { PIX_EXPIRY_CANCELLATION_REASON as EXPIRY_REASON } from '@/lib/constants/order-status';

const toastError = jest.fn();
const toastInfo = jest.fn();
jest.mock('@/lib/toast', () => ({
  appToast: {
    error: (m: string) => toastError(m),
    info: (m: string) => toastInfo(m),
    success: jest.fn(),
    warning: jest.fn(),
  },
}));

const mockPost = axios.post as jest.Mock;
const mockGet = axios.get as jest.Mock;

const CHARGE = {
  brCode: '00020126BR-CODE',
  brCodeBase64: 'data:image/png;base64,AAAA',
  devMode: false,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  amount: 187.4,
  expiresInSeconds: 3600,
};

beforeEach(() => {
  jest.clearAllMocks();
  // Drop any unconsumed mockResolvedValueOnce queue from the previous test.
  mockPost.mockReset();
  mockGet.mockReset();
  mockPost.mockResolvedValue({ data: { data: CHARGE } });
  mockGet.mockResolvedValue({ data: { data: { status: 'AWAITING_PAYMENT' } } });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PixModal', () => {
  it('leads with the amount and the QR code; copying is the single secondary action', async () => {
    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);

    await waitFor(() => expect(screen.getByText('R$ 187,40')).toBeInTheDocument());
    expect(screen.getByText('Pagamento Pix')).toBeInTheDocument();
    const qr = screen.getByAltText('QR Code Pix');
    const copy = screen.getByRole('button', { name: 'Copiar código Pix' });
    expect(qr.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(copy.className).toContain('bg-secondary');
    expect(screen.getByRole('button', { name: 'Fechar e pagar depois' }).className).toContain('border-primary');
    expect(screen.getByText('Aguardando o pagamento…')).toBeInTheDocument();
  });

  it('drops the clutter: no raw code string, instruction paragraph, pulse or dashed border', async () => {
    const { baseElement } = render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await waitFor(() => expect(screen.getByAltText('QR Code Pix')).toBeInTheDocument());

    expect(screen.queryByText(CHARGE.brCode)).not.toBeInTheDocument();
    expect(screen.queryByText(/Abra o app do seu banco/)).not.toBeInTheDocument();
    expect(baseElement.querySelector('.animate-pulse')).toBeNull();
    expect(baseElement.querySelector('.border-dashed')).toBeNull();
  });

  it('never uses the dark-surface text colour or lowered opacity on its text', async () => {
    const { baseElement } = render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('R$ 187,40')).toBeInTheDocument());
    const dialog = baseElement.querySelector('[data-testid="feedback-modal"]')!;
    expect(dialog.innerHTML).not.toContain('text-on-surface');
    expect(dialog.innerHTML).not.toMatch(/\bopacity-(60|70|80)\b/);
  });

  it('after copying, confirms and says where to paste', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Copiar código Pix' }));

    expect(await screen.findByRole('button', { name: 'Código copiado' })).toBeInTheDocument();
    expect(screen.getByText('Cole na opção Pix Copia e Cola do seu banco.')).toBeInTheDocument();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(CHARGE.brCode);
  });

  it('in the last 2 minutes only the bar turns to the warning colour', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({ data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:03:00.000Z', expiresInSeconds: 900 } } });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    const fill = () => screen.getByTestId('pix-progress-fill');
    expect(fill()).toHaveClass('bg-primary');
    await act(async () => { jest.advanceTimersByTime(61_000); });
    expect(fill()).toHaveClass('bg-warning');
    expect(screen.getByText('Pagamento Pix')).toBeInTheDocument();
  });

  it('"Fechar e pagar depois" leaves at once, with no confirmation step (the order page states the deadline)', async () => {
    const onClose = jest.fn();
    render(<PixModal orderId="order-1" mode="new" onClose={onClose} onConfirmed={jest.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fechar e pagar depois' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/O código vale até/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continuar pagando' })).not.toBeInTheDocument();
  });

  it('when reopened ("resume"), is titled "Pedido aguardando pagamento" and counts down from the original deadline', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({ data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:06:09.000Z' } } });

    render(<PixModal orderId="order-1" mode="resume" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText('Pedido aguardando pagamento')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/06:09/)).toBeInTheDocument());
  });

  it('once expired, a reopened order no longer says it is awaiting payment', async () => {
    jest.useFakeTimers();
    mockGet.mockResolvedValueOnce({ data: { data: { status: 'CANCELLED', cancellationReason: EXPIRY_REASON } } });

    render(<PixModal orderId="order-1" mode="resume" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('Pedido aguardando pagamento')).toBeInTheDocument();

    await act(async () => { jest.advanceTimersByTime(4_000); });
    await waitFor(() => expect(screen.getByText('O tempo para pagar acabou')).toBeInTheDocument());
    expect(screen.queryByText('Pedido aguardando pagamento')).not.toBeInTheDocument();
    expect(screen.getByText('Pagamento Pix')).toBeInTheDocument();
  });

  it('takes the amount from the charge, without an extra order read on open', async () => {
    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('R$ 187,40')).toBeInTheDocument());
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('a reopened charge sizes its bar against the full lifetime, not the time left', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({ data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:03:00.000Z', expiresInSeconds: 900 } } });

    render(<PixModal orderId="order-1" mode="resume" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    const value = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'));
    expect(value).toBeGreaterThanOrEqual(19);
    expect(value).toBeLessThanOrEqual(21);
  });

  it('Escape or a backdrop click leaves at once, like "Fechar e pagar depois"', async () => {
    const onClose = jest.fn();
    render(<PixModal orderId="order-1" mode="new" onClose={onClose} onConfirmed={jest.fn()} />);
    await screen.findByRole('button', { name: 'Copiar código Pix' });

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/O código vale até/)).not.toBeInTheDocument();
  });

  it('dismissing the expired screen starts a new order, never the cancelled order page', async () => {
    jest.useFakeTimers();
    const onClose = jest.fn();
    const onNewOrder = jest.fn();
    mockGet.mockResolvedValueOnce({ data: { data: { status: 'CANCELLED', cancellationReason: EXPIRY_REASON } } });

    render(<PixModal orderId="order-1" mode="new" onClose={onClose} onNewOrder={onNewOrder} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { jest.advanceTimersByTime(4_000); });
    await waitFor(() => expect(screen.getByText('O tempo para pagar acabou')).toBeInTheDocument());

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onNewOrder).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores dismissal during the "Pagamento confirmado" moment', async () => {
    jest.useFakeTimers();
    const onClose = jest.fn();
    const onConfirmed = jest.fn();
    mockGet.mockResolvedValue({ data: { data: { status: 'PAYMENT_APPROVED' } } });

    render(<PixModal orderId="order-1" mode="new" onClose={onClose} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { jest.advanceTimersByTime(4000); });
    await screen.findByText('Pagamento confirmado');

    fireEvent.keyDown(document, { key: 'Escape' });
    await act(async () => { jest.advanceTimersByTime(1200); });

    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('shows "Pagamento confirmado" before leaving for the order', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockGet.mockResolvedValue({ data: { data: { status: 'PAYMENT_APPROVED' } } });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { jest.advanceTimersByTime(4000); });

    expect(await screen.findByText('Pagamento confirmado')).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(1200); });
    expect(onConfirmed).toHaveBeenCalledWith('order-1');
  });

  it('stops polling once the order leaves AWAITING_PAYMENT, and confirms', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockGet
      .mockResolvedValueOnce({ data: { data: { status: 'AWAITING_PAYMENT' } } })
      .mockResolvedValueOnce({ data: { data: { status: 'PAYMENT_APPROVED' } } });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    // let the charge-create promise settle
    await act(async () => { await Promise.resolve(); });

    await act(async () => { jest.advanceTimersByTime(4000); }); // tick 1 -> AWAITING
    await act(async () => { jest.advanceTimersByTime(4000); }); // tick 2 -> APPROVED
    await act(async () => { jest.advanceTimersByTime(1200); }); // "Pagamento confirmado" moment

    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith('order-1'));

    const callsAfterConfirm = mockGet.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(mockGet.mock.calls.length).toBe(callsAfterConfirm); // interval cleared
  });

  it('"Simular pagamento" only asks for the simulation; the order confirms through the regular poll, as in production', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockPost.mockImplementation(async (url: string) =>
      url.endsWith('/pix/simulate')
        ? { data: { data: { status: 'AWAITING_PAYMENT' } } }
        : { data: { data: { ...CHARGE, devMode: true } } },
    );

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => { fireEvent.click(screen.getByText(/Simular pagamento/)); });

    expect(mockPost).toHaveBeenCalledWith('/api/orders/order-1/pix/simulate');
    expect(toastInfo).toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled(); // no shortcut: the webhook confirms

    mockGet.mockResolvedValue({ data: { data: { status: 'PAYMENT_APPROVED' } } });
    await act(async () => { jest.advanceTimersByTime(4000); });
    await act(async () => { jest.advanceTimersByTime(1200); });
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith('order-1'));
  });

  it('renders a mm:ss countdown from charge.expiresAt, ticking down', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({
      data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:01:05.000Z' } }, // 65s out
    });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    await waitFor(() => expect(screen.getByText(/01:05/)).toBeInTheDocument());
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(screen.getByText(/00:05/)).toBeInTheDocument();
  });

  it('renders a progress bar that shrinks toward zero as the deadline approaches', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({
      data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:00:10.000Z', expiresInSeconds: 10 } }, // 10s out
    });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    const bar = screen.getByRole('progressbar');
    expect(Number(bar.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(95);

    await act(async () => { jest.advanceTimersByTime(5000); });
    const halfway = Number(bar.getAttribute('aria-valuenow'));
    expect(halfway).toBeGreaterThanOrEqual(45);
    expect(halfway).toBeLessThanOrEqual(55);
  });

  it('at zero, with no observed payment, reads the order once and shows the expired state (no redirect)', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    const onConfirmed = jest.fn();
    mockPost.mockResolvedValue({
      data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:00:03.000Z' } }, // 3s out
    });
    mockGet.mockResolvedValue({ data: { data: { status: 'CANCELLED', cancellationReason: EXPIRY_REASON } } });
    const onNewOrder = jest.fn();

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onNewOrder={onNewOrder} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });

    // 3s < the 4s poll interval, so the only GET is the countdown-triggered
    // authoritative read, not the regular poll.
    await act(async () => { jest.advanceTimersByTime(3_000); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenLastCalledWith('/api/orders/order-1');
    expect(await screen.findByRole('heading', { name: 'O tempo para pagar acabou' })).toBeInTheDocument();
    expect(screen.getByText('O pedido foi cancelado. Você pode comprar os mesmos itens de novo.')).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Fazer novo pedido' }));
    expect(onNewOrder).toHaveBeenCalledTimes(1);
  });

  it('a poll tick observing CANCELLED stops the poll and shows the expired state', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockGet.mockResolvedValueOnce({ data: { data: { status: 'CANCELLED', cancellationReason: EXPIRY_REASON } } });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => { jest.advanceTimersByTime(4_000); }); // one poll tick
    await waitFor(() => expect(screen.getByText('O tempo para pagar acabou')).toBeInTheDocument());
    expect(onConfirmed).not.toHaveBeenCalled();

    const callsAfterExpired = mockGet.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(20_000); });
    expect(mockGet.mock.calls.length).toBe(callsAfterExpired); // poll cleared
  });

  it('surfaces a copy failure instead of throwing', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
    });

    render(<PixModal orderId="order-1" mode="new" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar código Pix' }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/não foi possível copiar/i)),
    );
  });

  it('shows pending feedback and blocks duplicate closes when isClosing is true', async () => {
    const onClose = jest.fn();
    render(<PixModal orderId="order-1" mode="new" onClose={onClose} onConfirmed={jest.fn()} isClosing />);

    await waitFor(() => expect(screen.getByText('R$ 187,40')).toBeInTheDocument());
    const closeButton = screen.getByRole('button', { name: /fechar e pagar depois/i });
    expect(closeButton).toBeDisabled();
    expect(closeButton).toHaveAttribute('aria-busy', 'true');

    fireEvent.click(closeButton);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
