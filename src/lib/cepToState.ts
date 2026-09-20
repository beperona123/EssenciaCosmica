/**
 * Maps a CEP to its Brazilian state (UF) by the first-5-digit range Correios
 * assigns per state. Used only to pick the flat `ShippingRule` fallback price
 * for a pre-auth freight estimate (`POST /api/shipping/quote`) — the live
 * SuperFrete quote itself needs no state, only the CEP pair. A handful of
 * DF/GO/MT/RO boundaries are approximate; acceptable for an estimate that is
 * always clearly marked `estimated`.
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

/** Returns the two-letter UF for `cep` (mask optional), or `null` if malformed. */
export function cepToState(cep: string): string | null {
  const digits = cep.replace(/\D/g, '');
  if (digits.length !== 8) return null;

  const prefix = Number(digits.slice(0, 5));
  const range = RANGES.find((r) => prefix <= r.maxPrefix);
  return range?.state ?? null;
}
