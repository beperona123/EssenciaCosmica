import { cepToState } from './cepToState';

describe('cepToState', () => {
  it('maps a São Paulo CEP', () => {
    expect(cepToState('01310-100')).toBe('SP');
  });

  it('maps a Rio de Janeiro CEP', () => {
    expect(cepToState('20040-020')).toBe('RJ');
  });

  it('maps an unmasked CEP', () => {
    expect(cepToState('90000000')).toBe('RS');
  });

  it('maps the lowest and highest CEPs', () => {
    expect(cepToState('01000-000')).toBe('SP');
    expect(cepToState('99999-999')).toBe('RS');
  });

  it('returns null for a malformed CEP', () => {
    expect(cepToState('123')).toBeNull();
    expect(cepToState('')).toBeNull();
  });
});
