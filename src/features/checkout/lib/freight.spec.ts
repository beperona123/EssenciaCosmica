import { deliveryWindow, type ShippingOption } from './freight';

const option = (o: Partial<ShippingOption>): ShippingOption => ({
  serviceId: 1,
  name: 'PAC',
  carrier: 'Correios',
  price: 10,
  deliveryDays: null,
  deliveryRangeMin: null,
  deliveryRangeMax: null,
  estimated: false,
  ...o,
});

// checkout-quote-and-address-guards B-12: "Chega em 1 dias úteis".
describe('deliveryWindow', () => {
  it('uses the singular for one business day', () => {
    expect(deliveryWindow(option({ deliveryRangeMin: 1, deliveryRangeMax: 1 }))).toBe('1 dia útil');
    expect(deliveryWindow(option({ deliveryDays: 1 }))).toBe('1 dia útil');
  });

  it('keeps the plural and the range otherwise', () => {
    expect(deliveryWindow(option({ deliveryRangeMin: 2, deliveryRangeMax: 2 }))).toBe('2 dias úteis');
    expect(deliveryWindow(option({ deliveryRangeMin: 1, deliveryRangeMax: 3 }))).toBe('1 a 3 dias úteis');
    expect(deliveryWindow(option({ deliveryDays: 5 }))).toBe('5 dias úteis');
  });

  it('has no window without an estimate', () => {
    expect(deliveryWindow(option({}))).toBeNull();
  });
});
