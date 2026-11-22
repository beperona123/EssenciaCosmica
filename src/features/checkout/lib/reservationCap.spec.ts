import { capToGrant } from './reservationCap';

describe('capToGrant', () => {
  it('passes a fully granted request through unchanged', () => {
    expect(capToGrant({ existing: 0, desired: 2, granted: 5 })).toEqual({
      nextQuantity: 2,
      outcome: 'full',
      message: null,
    });
  });

  it('caps a clamped add and reports the shortfall message', () => {
    expect(capToGrant({ existing: 0, desired: 3, granted: 1 })).toEqual({
      nextQuantity: 1,
      outcome: 'partial',
      message: 'Apenas 1 unidades disponíveis',
    });
  });

  it('keeps a stepper line where it was when no more can be granted', () => {
    // raising 2 -> 3 but only 2 available
    expect(capToGrant({ existing: 2, desired: 3, granted: 2 })).toEqual({
      nextQuantity: 2,
      outcome: 'partial',
      message: 'Apenas 2 unidades disponíveis',
    });
  });

  it('returns "none" when nothing can be granted and the cart was empty', () => {
    expect(capToGrant({ existing: 0, desired: 1, granted: 0 })).toEqual({
      nextQuantity: 0,
      outcome: 'none',
      message: 'Apenas 0 unidades disponíveis',
    });
  });

  it('blames the per-product limit, not stock, when the server says the limit cut the grant', () => {
    expect(capToGrant({ existing: 5, desired: 6, granted: 5, limitReached: true })).toEqual({
      nextQuantity: 5,
      outcome: 'partial',
      message: 'Não é possível adicionar mais de 5 unidades do mesmo produto',
      limitReached: true,
    });
  });

  it('keeps the stock sentence when the limit did not cut the grant', () => {
    const result = capToGrant({ existing: 2, desired: 3, granted: 2, limitReached: false });
    expect(result.message).toBe('Apenas 2 unidades disponíveis');
    expect(result.limitReached).toBeFalsy();
  });

  it('treats a desired quantity past the limit as the limit even without the server flag', () => {
    const result = capToGrant({ existing: 5, desired: 6, granted: 5 });
    expect(result.limitReached).toBe(true);
    expect(result.message).toBe('Não é possível adicionar mais de 5 unidades do mesmo produto');
  });

  it('never returns a quantity above granted', () => {
    expect(capToGrant({ existing: 5, desired: 6, granted: 3 }).nextQuantity).toBe(3);
  });
});
