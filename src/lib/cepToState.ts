/**
 * Faixas de prefixo de 5 dígitos dos Correios usadas apenas no fallback de `ShippingRule` para frete estimado.
 * Fronteiras de DF/GO/MT/RO são aproximadas, aceitáveis porque o resultado sempre sai marcado como `estimated`.
 */
const RANGES: readonly { maxPrefix: number; state: string }[] = [
  { maxPrefix: 19999, state: 'SP' },
  { maxPrefix: 28999, state: 'RJ' },
  { maxPrefix: 29999, state: 'ES' },
  { maxPrefix: 39999, state: 'MG' },
  { maxPrefix: 48999, state: 'BA' },
  { maxPrefix: 49999, state: 'SE' },
  { maxPrefix: 56999, state: 'PE' },
  { maxPrefix: 57999, state: 'AL' },
  { maxPrefix: 58999, state: 'PB' },
  { maxPrefix: 59999, state: 'RN' },
  { maxPrefix: 63999, state: 'CE' },
  { maxPrefix: 64999, state: 'PI' },
  { maxPrefix: 65999, state: 'MA' },
  { maxPrefix: 68899, state: 'PA' },
  { maxPrefix: 68999, state: 'AP' },
  { maxPrefix: 69299, state: 'AM' },
  { maxPrefix: 69399, state: 'RR' },
  { maxPrefix: 69899, state: 'AM' },
  { maxPrefix: 69999, state: 'AC' },
  { maxPrefix: 73699, state: 'DF' },
  { maxPrefix: 76799, state: 'GO' },
  { maxPrefix: 76999, state: 'RO' },
  { maxPrefix: 77999, state: 'TO' },
  { maxPrefix: 78899, state: 'MT' },
  { maxPrefix: 78999, state: 'RO' },
  { maxPrefix: 79999, state: 'MS' },
  { maxPrefix: 87999, state: 'PR' },
  { maxPrefix: 89999, state: 'SC' },
  { maxPrefix: 99999, state: 'RS' },
];

export function cepToState(cep: string): string | null {
  const digits = cep.replace(/\D/g, '');
  if (digits.length !== 8) return null;

  const prefix = Number(digits.slice(0, 5));
  const range = RANGES.find((r) => prefix <= r.maxPrefix);
  return range?.state ?? null;
}
