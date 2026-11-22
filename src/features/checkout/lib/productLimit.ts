/**
 * Storefront wording and test for the per-product limit (owner decision 17,
 * `fix-cart-reservation-hoarding`). The number comes from the server's constant, never from a
 * component, so the sentences cannot drift from the rule.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md` — "Cart quantity cannot exceed the granted amount".
 */
import { MAX_UNITS_PER_PRODUCT } from '@/lib/constants/cart-reservation';

/** True when a line already holds the most units of one product a cart may carry. */
export const atProductLimit = (quantity: number): boolean => quantity >= MAX_UNITS_PER_PRODUCT;

/** The toast shown when the buyer tries to go past the limit. */
export const productLimitToastMessage = (): string =>
  `Não é possível adicionar mais de ${MAX_UNITS_PER_PRODUCT} unidades do mesmo produto`;

/** The persistent notice shown next to a line (or the product page) that is at the limit. */
export const productLimitNoticeMessage = (): string =>
  `Você chegou no limite de ${MAX_UNITS_PER_PRODUCT} unidades deste produto`;

/** The accessible name of an increase control that is at the limit. */
export const productLimitControlLabel = (): string =>
  `Limite de ${MAX_UNITS_PER_PRODUCT} unidades por produto atingido`;
