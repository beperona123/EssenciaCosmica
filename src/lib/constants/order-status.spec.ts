import { PIX_EXPIRY_CANCELLATION_REASON } from './order-status';

describe('order-status constants', () => {
  it('exports the standard PIX expiry cancellation reason', () => {
    expect(PIX_EXPIRY_CANCELLATION_REASON).toBe('O pagamento do pedido não foi confirmado');
  });
});
