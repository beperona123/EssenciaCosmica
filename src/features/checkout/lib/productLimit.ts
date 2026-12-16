// Reusa a constante MAX_UNITS_PER_PRODUCT do servidor para o texto da vitrine nunca divergir da regra
import { MAX_UNITS_PER_PRODUCT } from '@/lib/constants/cart-reservation';

export const atProductLimit = (quantity: number): boolean => quantity >= MAX_UNITS_PER_PRODUCT;

export const productLimitToastMessage = (): string =>
  `Não é possível adicionar mais de ${MAX_UNITS_PER_PRODUCT} unidades do mesmo produto`;

/** The persistent notice shown next to a line (or the product page) that is at the limit. */
export const productLimitNoticeMessage = (): string =>
  `Você chegou no limite de ${MAX_UNITS_PER_PRODUCT} unidades deste produto`;

/** The accessible name of an increase control that is at the limit. */
export const productLimitControlLabel = (): string =>
  `Limite de ${MAX_UNITS_PER_PRODUCT} unidades por produto atingido`;
