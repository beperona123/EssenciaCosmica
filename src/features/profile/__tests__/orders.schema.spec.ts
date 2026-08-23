import { orderSchema, OrderData } from '../schemas/orders.schema';

describe('Orders Schema', () => {
  it('should validate a correct order', () => {
    const validOrder = {
      id: '#12345',
      status: 'Aguardando Pagamento',
      date: '2023-10-01',
      products: [],
      address: {},
      subtotal: 100,
      shippingValue: 10,
      promotionDiscount: 0,
      couponDiscount: 0,
      total: 110,
    };
    
    const result = orderSchema.safeParse(validOrder);
    expect(result.success).toBe(true);
  });
});
