import type { QuotedRejection } from '../hooks/useOrderQuote';
import { formatPrice } from './freight';

/** pt-BR sentence telling the buyer which condition a coupon does not meet. */
export function couponRejectionMessage({ code, reason, threshold }: QuotedRejection): string {
  switch (reason) {
    case 'MINIMUM_SUBTOTAL':
      return `O cupom ${code} vale para compras a partir de ${formatPrice(threshold ?? 0)}.`;
    case 'MINIMUM_QUANTITY': {
      const units = threshold ?? 1;
      return `O cupom ${code} vale para compras com pelo menos ${units} ${units === 1 ? 'unidade' : 'unidades'}.`;
    }
    case 'USAGE_LIMIT':
      return `O cupom ${code} atingiu o limite de usos.`;
    case 'EXPIRED':
      return `O cupom ${code} está fora do período de validade.`;
  }
}
