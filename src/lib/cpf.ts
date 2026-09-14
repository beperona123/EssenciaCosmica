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
