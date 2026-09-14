import { mapApiOrder, type ApiOrder } from './mapApiOrder';

function baseOrder(overrides: Partial<ApiOrder> = {}): ApiOrder {
  return {
    id: 'order-1',
    status: 'AWAITING_PAYMENT',
    subtotal: 100,
    shipping: 10,
    total: 110,
    createdAt: '2026-01-01T00:00:00.000Z',
    orderItems: [],
    promotions: [],
    ...overrides,
  };
}

describe('mapApiOrder', () => {
  it('maps a null shippingAddress to a null address', () => {
    const result = mapApiOrder(baseOrder({ shippingAddress: null }));
    expect(result.address).toBeNull();
  });

  it('maps a missing shippingAddress (order predating the snapshot) to a null address', () => {
    const result = mapApiOrder(baseOrder());
    expect(result.address).toBeNull();
  });

  it('maps a real shippingAddress snapshot into the UI address shape', () => {
    const result = mapApiOrder(
      baseOrder({
        shippingAddress: {
          street: 'Rua Teste',
          number: '100',
          complement: 'Apto 2',
          district: 'Centro',
          city: 'São Paulo',
          state: 'SP',
          cep: '01000-000',
        },
      }),
    );

    expect(result.address).toEqual({
      street: 'Rua Teste',
      number: '100',
      complement: 'Apto 2',
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
      zipCode: '01000-000',
    });
  });
});
