import { isValidCpf, normalizeCpf, formatCpf } from './cpf';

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

describe('normalizeCpf', () => {
  it('strips punctuation from a masked CPF', () => {
    expect(normalizeCpf('529.982.247-25')).toBe('52998224725');
  });

  it('preserves an already unmasked 11-digit CPF', () => {
    expect(normalizeCpf('52998224725')).toBe('52998224725');
  });

  it('strips non-digit whitespace and characters', () => {
    expect(normalizeCpf(' 529.982.247-25 ')).toBe('52998224725');
  });

  it('handles empty string', () => {
    expect(normalizeCpf('')).toBe('');
  });
});

describe('formatCpf', () => {
  it('formats 11 digits to standard 000.000.000-00 mask', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
  });

  it('formats an already masked string consistently', () => {
    expect(formatCpf('529.982.247-25')).toBe('529.982.247-25');
  });

  it('returns original string if not 11 digits', () => {
    expect(formatCpf('123')).toBe('123');
    expect(formatCpf('')).toBe('');
  });
});
