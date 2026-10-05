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

/**
 * When it arrives, plus the reminder that the price is final
 * (`checkout-shipping-quote` "The buyer chooses a service at its final price").
 * The per-state fallback has no estimate: its date is confirmed at dispatch.
 */
export function shippingOptionDetail(option: ShippingOption): string {
  let when: string;
  if (option.deliveryRangeMin != null && option.deliveryRangeMax != null) {
    when = option.deliveryRangeMin === option.deliveryRangeMax
      ? `Chega em ${option.deliveryRangeMin} dias úteis.`
      : `Chega em ${option.deliveryRangeMin} a ${option.deliveryRangeMax} dias úteis.`;
  } else if (option.deliveryDays != null) {
    when = `Chega em ${option.deliveryDays} dias úteis.`;
  } else {
    when = 'Prazo confirmado quando o pedido for despachado.';
  }
  return `${when} Esse é o valor final do frete.`;
}
