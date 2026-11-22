/**
 * Decide the cart quantity to store after a `PUT /api/cart/reservations`,
 * capped at what the server actually granted.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md` — "Cart quantity
 * cannot exceed the granted amount".
 */

import { atProductLimit, productLimitToastMessage } from './productLimit';

export type CapOutcome = 'full' | 'partial' | 'none';

export interface CapInput {
  /** Units already in the cart for this line before the change. */
  existing: number;
  /** Units the buyer is trying to have in the cart (existing + step). */
  desired: number;
  /** Units the server granted (`min(desired, availableToPromise)`). */
  granted: number;
  /** `limitReached` of the reservation response: the per-product limit, not stock, cut the grant. */
  limitReached?: boolean;
}

export interface CapResult {
  /** Quantity the cart line should now hold. Never above `granted`. */
  nextQuantity: number;
  /**
   * `full` — the whole request was granted.
   * `partial` — clamped below `desired`, but the line changed / exists.
   * `none` — nothing could be granted and there was nothing before.
   */
  outcome: CapOutcome;
  /** pt-BR message to surface when the grant was clamped, else `null`. */
  message: string | null;
  /** Present (true) only when the clamp is the per-product limit, so the caller shows the limit toast, not a stock error. */
  limitReached?: true;
}

export function capToGrant({ existing, desired, granted, limitReached }: CapInput): CapResult {
  if (granted >= desired) {
    return { nextQuantity: desired, outcome: 'full', message: null };
  }
  const nextQuantity = Math.max(0, Math.min(granted, desired));
  const changedOrExists = nextQuantity > 0 || existing > 0;
  // The limit explains the clamp when the server says so, or when the buyer asked for more than the limit.
  if (limitReached || atProductLimit(desired - 1)) {
    return { nextQuantity, outcome: changedOrExists ? 'partial' : 'none', message: productLimitToastMessage(), limitReached: true };
  }
  return {
    nextQuantity,
    outcome: changedOrExists ? 'partial' : 'none',
    message: `Apenas ${granted} unidades disponíveis`,
  };
}
