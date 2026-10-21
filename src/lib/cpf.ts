/**
 * Validates a Brazilian CPF: 11 digits (mask characters stripped), not one of
 * the known-invalid all-same-digit sequences, and both check digits correct
 * per the standard mod-11 algorithm. Used by `POST /api/orders` — a
 * recipient CPF is required for NF-e emission (`checkout-shipping-quote`).
 */
export function isValidCpf(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const checkDigit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += Number(digits[i]) * (length + 1 - i);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10]);
}

/**
 * Normalizes a CPF by stripping all non-digit characters.
 */
export function normalizeCpf(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Formats an 11-digit CPF string into standard mask 000.000.000-00.
 * If the string does not have 11 digits, returns the original value.
 */
export function formatCpf(value: string): string {
  const digits = normalizeCpf(value);
  if (digits.length !== 11) return value;
  return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}
