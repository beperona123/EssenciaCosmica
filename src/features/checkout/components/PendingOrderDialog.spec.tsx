import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PendingOrderDialog } from './PendingOrderDialog';

const ORDER = { id: 'c0cf1f46-a2cd-439a-9c0b-232eaa5bc1ac', total: 92, payBy: '2026-11-22T20:30:00.000Z' };

function setup(overrides: Partial<React.ComponentProps<typeof PendingOrderDialog>> = {}) {
  const props = {
    order: ORDER,
    isCancelling: false,
    onPay: jest.fn(),
    onCancelAndMerge: jest.fn(),
    onClose: jest.fn(),
    ...overrides,
  };
  render(<PendingOrderDialog {...props} />);
  return props;
}

describe('PendingOrderDialog (checkout-pending-order-modal)', () => {
  it('explains there is an order to pay and shows its reference and total', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: 'Você já tem um pedido aguardando pagamento' });
    expect(dialog).toHaveTextContent('C0CF1F46');
    expect(dialog).toHaveTextContent('R$');
    expect(dialog).toHaveTextContent('92');
    expect(dialog).toHaveTextContent(/cancele/i);
  });

  it('names the pay-by time while it is still ahead, and drops it once it has passed (the sweeper has not run yet)', () => {
    const ahead = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const behind = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const first = render(<PendingOrderDialog order={{ ...ORDER, payBy: ahead }} isCancelling={false} onPay={jest.fn()} onCancelAndMerge={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByRole('dialog')).toHaveTextContent(/pague até/);
    first.unmount();
    render(<PendingOrderDialog order={{ ...ORDER, payBy: behind }} isCancelling={false} onPay={jest.fn()} onCancelAndMerge={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('C0CF1F46');
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/pague até/);
  });

  it('renders nothing without a pending order', () => {
    setup({ order: null });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"Pagar pedido pendente" opens that order once, even on a double click', async () => {
    const props = setup();
    const pay = screen.getByRole('button', { name: 'Pagar pedido pendente' });
    await userEvent.dblClick(pay);
    expect(props.onPay).toHaveBeenCalledTimes(1);
  });

  it('"Voltar" and Escape close without touching the order', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await userEvent.keyboard('{Escape}');
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(props.onCancelAndMerge).not.toHaveBeenCalled();
    expect(props.onPay).not.toHaveBeenCalled();
  });

  it('cancelling asks for confirmation first, then acts once', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar e juntar ao carrinho' }));
    expect(props.onCancelAndMerge).not.toHaveBeenCalled();

    const confirm = screen.getByRole('button', { name: 'Sim, cancelar e juntar' });
    await userEvent.dblClick(confirm);
    expect(props.onCancelAndMerge).toHaveBeenCalledTimes(1);
  });

  it('"Manter pedido" in the confirmation goes back to the three actions', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar e juntar ao carrinho' }));
    await userEvent.click(screen.getByRole('button', { name: 'Manter pedido' }));
    expect(screen.getByRole('button', { name: 'Pagar pedido pendente' })).toBeInTheDocument();
    expect(props.onCancelAndMerge).not.toHaveBeenCalled();
  });

  it('lets the buyer confirm again after a cancel that failed', async () => {
    const props = { order: ORDER, isCancelling: false, onPay: jest.fn(), onCancelAndMerge: jest.fn(), onClose: jest.fn() };
    const view = render(<PendingOrderDialog {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar e juntar ao carrinho' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar e juntar' }));
    expect(props.onCancelAndMerge).toHaveBeenCalledTimes(1);
    // The request ran (isCancelling on) and failed (off): the same modal is still open.
    view.rerender(<PendingOrderDialog {...props} isCancelling />);
    view.rerender(<PendingOrderDialog {...props} isCancelling={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar e juntar' }));
    expect(props.onCancelAndMerge).toHaveBeenCalledTimes(2);
  });

  it('disables every action while the cancel runs', () => {
    setup({ isCancelling: true });
    const dialog = screen.getByRole('dialog');
    within(dialog)
      .getAllByRole('button')
      .forEach((button) => expect(button).toBeDisabled());
  });

  it('keeps focus inside the dialog', async () => {
    setup();
    const dialog = screen.getByRole('dialog');
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });
});
