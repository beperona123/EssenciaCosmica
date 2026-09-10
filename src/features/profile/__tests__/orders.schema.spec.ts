import { orderSchema } from '../schemas/orders.schema';

describe('Orders Schema', () => {
  it('should validate a correct order', () => {
    const validOrder = {
      id: '#12345',
      status: 'AWAITING_PAYMENT',
      date: '2023-10-01',
      products: [],
      address: null,
      subtotal: 100,
      shippingValue: 10,
      promotions: [],
      total: 110,
    };

    const result = orderSchema.safeParse(validOrder);
    expect(result.success).toBe(true);
  });

  it('should validate a cancelled order with reason and date', () => {
    const cancelledOrder = {
      id: '#12345',
      status: 'CANCELLED',
      date: '2023-10-01',
      products: [],
      address: null,
      subtotal: 100,
      shippingValue: 10,
      promotions: [],
      total: 110,
      cancellationReason: 'Out of stock',
      cancelledAt: '2023-10-02T10:00:00.000Z',
    };

    const result = orderSchema.safeParse(cancelledOrder);
    expect(result.success).toBe(true);
  });

  it('should reject a status outside the real order lifecycle', () => {
    const result = orderSchema.safeParse({
      id: '#12345',
      status: 'FAKE_STATUS',
      date: '2023-10-01',
      products: [],
      subtotal: 100,
      shippingValue: 10,
      promotions: [],
      total: 110,
    });
    expect(result.success).toBe(false);
  });
});
