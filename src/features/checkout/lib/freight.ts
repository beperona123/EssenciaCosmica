/** A freight option as `POST /api/orders/quote` returns it. */
export interface ShippingOption {
  serviceId: number;
  name: string;
  carrier: string | null;
  price: number;
  deliveryDays: number | null;
  deliveryRangeMin: number | null;
  deliveryRangeMax: number | null;
  estimated: boolean;
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatPrice = (price: number) => BRL.format(price);

/** The freight the buyer pays: "Grátis" at zero, otherwise the BRL amount. */
export function formatFreight(price: number): string {
  return price === 0 ? 'Grátis' : BRL.format(price);
}

/** "Correios PAC", or just the service name for a carrier-less option. */
export function shippingOptionLabel(option: Pick<ShippingOption, 'carrier' | 'name'>): string {
  return option.carrier ? `${option.carrier} ${option.name}` : option.name;
}

const businessDays = (n: number) => (n === 1 ? '1 dia útil' : `${n} dias úteis`);

/** "5 a 8 dias úteis", "1 dia útil", or null when the option has no estimate. */
export function deliveryWindow(option: ShippingOption): string | null {
  if (option.deliveryRangeMin != null && option.deliveryRangeMax != null) {
    return option.deliveryRangeMin === option.deliveryRangeMax
      ? businessDays(option.deliveryRangeMin)
      : `${option.deliveryRangeMin} a ${option.deliveryRangeMax} dias úteis`;
  }
  if (option.deliveryDays != null) return businessDays(option.deliveryDays);
  return null;
}

/**
 * When it arrives, plus the reminder that the price is final
 * (`checkout-shipping-quote` "The buyer chooses a service at its final price").
 * The per-state fallback has no estimate: its date is confirmed at dispatch.
 */
export function shippingOptionDetail(option: ShippingOption): string {
  const range = deliveryWindow(option);
  const when = range ? `Chega em ${range}.` : 'Prazo confirmado quando o pedido for despachado.';
  return `${when} Esse é o valor final do frete.`;
}
