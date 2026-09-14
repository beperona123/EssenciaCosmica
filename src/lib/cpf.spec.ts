import { isValidCpf } from './cpf';

describe('isValidCpf', () => {
  it('accepts a valid unmasked CPF', () => {
    expect(isValidCpf('11144477735')).toBe(true);
  });

  it('accepts a valid masked CPF', () => {
    expect(isValidCpf('111.444.777-35')).toBe(true);
  });

  it('rejects a CPF with a wrong check digit', () => {
    expect(isValidCpf('11144477736')).toBe(false);
  });

  it('rejects an all-same-digit sequence', () => {
    expect(isValidCpf('00000000000')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
  });

  it('rejects the wrong length', () => {
    expect(isValidCpf('123456789')).toBe(false);
    expect(isValidCpf('')).toBe(false);
  });
});
