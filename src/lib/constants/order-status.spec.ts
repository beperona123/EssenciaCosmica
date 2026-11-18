import { ORDER_LIFECYCLE_STATUSES } from './order-status';

// checkout-quote-and-address-guards B-09: the timeline showed "Separando
// Pedido" before "Pagamento Aprovado". An order is separated after payment.
describe('ORDER_LIFECYCLE_STATUSES', () => {
  it('follows the lifecycle: payment, approval, separation, shipping, delivery', () => {
    expect(ORDER_LIFECYCLE_STATUSES).toEqual(['AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED']);
  });
});
