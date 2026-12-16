// Limita a quantidade salva no carrinho ao valor realmente concedido por PUT /api/cart/reservations

import { atProductLimit, productLimitToastMessage } from './productLimit';

export type CapOutcome = 'full' | 'partial' | 'none';

export interface CapInput {
  existing: number;
  desired: number;
  granted: number;
  // True quando o teto por produto (e não o estoque) limitou a concessão
  limitReached?: boolean;
}

export interface CapResult {
  nextQuantity: number;
  outcome: CapOutcome;
  message: string | null;
  // Presente apenas quando o corte veio do limite por produto para exibir o toast de limite em vez de erro de estoque
  limitReached?: true;
}

export function capToGrant({ existing, desired, granted, limitReached }: CapInput): CapResult {
  if (granted >= desired) {
    return { nextQuantity: desired, outcome: 'full', message: null };
  }
  const nextQuantity = Math.max(0, Math.min(granted, desired));
  const changedOrExists = nextQuantity > 0 || existing > 0;
  if (limitReached || atProductLimit(desired - 1)) {
    return { nextQuantity, outcome: changedOrExists ? 'partial' : 'none', message: productLimitToastMessage(), limitReached: true };
  }
  return {
    nextQuantity,
    outcome: changedOrExists ? 'partial' : 'none',
    message: `Apenas ${granted} unidades disponíveis`,
  };
}
