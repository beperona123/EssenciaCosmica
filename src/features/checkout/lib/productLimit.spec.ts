import { MAX_UNITS_PER_PRODUCT } from '@/lib/constants/cart-reservation';
import {
  atProductLimit,
  productLimitControlLabel,
  productLimitNoticeMessage,
  productLimitToastMessage,
} from './productLimit';

describe('productLimit', () => {
  it('knows when a line is at or past the per-product limit', () => {
    expect(atProductLimit(MAX_UNITS_PER_PRODUCT - 1)).toBe(false);
    expect(atProductLimit(MAX_UNITS_PER_PRODUCT)).toBe(true);
    expect(atProductLimit(MAX_UNITS_PER_PRODUCT + 1)).toBe(true);
  });

  it('words the three limit messages from the limit, never a typed number', () => {
    expect(productLimitToastMessage()).toBe(`Não é possível adicionar mais de ${MAX_UNITS_PER_PRODUCT} unidades do mesmo produto`);
    expect(productLimitNoticeMessage()).toBe(`Você chegou no limite de ${MAX_UNITS_PER_PRODUCT} unidades deste produto`);
    expect(productLimitControlLabel()).toBe(`Limite de ${MAX_UNITS_PER_PRODUCT} unidades por produto atingido`);
  });
});
