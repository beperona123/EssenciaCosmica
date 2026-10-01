import { z } from 'zod';

/**
 * The 27 federative units — 26 states plus the Distrito Federal — the only
 * values an address's UF can take (`address-cep-autofill`). One list for every
 * address form, server schema and the admin shipping table.
 */
export const BRAZILIAN_STATES = [
  { uf: 'AC', name: 'Acre' },
  { uf: 'AL', name: 'Alagoas' },
  { uf: 'AP', name: 'Amapá' },
  { uf: 'AM', name: 'Amazonas' },
  { uf: 'BA', name: 'Bahia' },
  { uf: 'CE', name: 'Ceará' },
  { uf: 'DF', name: 'Distrito Federal' },
  { uf: 'ES', name: 'Espírito Santo' },
  { uf: 'GO', name: 'Goiás' },
  { uf: 'MA', name: 'Maranhão' },
  { uf: 'MT', name: 'Mato Grosso' },
  { uf: 'MS', name: 'Mato Grosso do Sul' },
  { uf: 'MG', name: 'Minas Gerais' },
  { uf: 'PA', name: 'Pará' },
  { uf: 'PB', name: 'Paraíba' },
  { uf: 'PR', name: 'Paraná' },
  { uf: 'PE', name: 'Pernambuco' },
  { uf: 'PI', name: 'Piauí' },
  { uf: 'RJ', name: 'Rio de Janeiro' },
  { uf: 'RN', name: 'Rio Grande do Norte' },
  { uf: 'RS', name: 'Rio Grande do Sul' },
  { uf: 'RO', name: 'Rondônia' },
  { uf: 'RR', name: 'Roraima' },
  { uf: 'SC', name: 'Santa Catarina' },
  { uf: 'SP', name: 'São Paulo' },
  { uf: 'SE', name: 'Sergipe' },
  { uf: 'TO', name: 'Tocantins' },
] as const;

export type Uf = (typeof BRAZILIAN_STATES)[number]['uf'];

export const UF_CODES = BRAZILIAN_STATES.map((s) => s.uf) as [Uf, ...Uf[]];

const UF_SET: ReadonlySet<string> = new Set(UF_CODES);

export function isUf(value: string): value is Uf {
  return UF_SET.has(value);
}

/**
 * One of the 27 UFs. Typed as a plain string on purpose: an enum type would
 * ripple into every form default (`''`) and database row that carries a UF.
 */
export const ufSchema = z.string().refine((value) => UF_SET.has(value), 'Selecione um estado da lista');

const NAMES: Record<string, string> = Object.fromEntries(BRAZILIAN_STATES.map((s) => [s.uf, s.name]));

/** The state's name for a UF, or the UF itself when it isn't one of the 27. */
export function stateName(uf: string): string {
  return NAMES[uf] ?? uf;
}
