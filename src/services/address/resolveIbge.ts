import { CepService } from './cep.service';

const IBGE_CODE_RE = /^\d{7}$/;

/** Returns a trimmed 7-digit IBGE municipality code, or `null` when missing/invalid. */
export function normalizeIbge(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  return trimmed && IBGE_CODE_RE.test(trimmed) ? trimmed : null;
}

/**
 * Returns the 7-digit IBGE municipality code from an address snapshot when
 * already stored, falling back to `CepService.lookup(cep)` otherwise (`null`
 * when unavailable or absent).
 */
export async function resolveIbgeFromCep(
  cep: string,
  existing?: string | null,
): Promise<string | null> {
  const validExisting = normalizeIbge(existing);
  if (validExisting) return validExisting;
  if (!cep.trim()) return null;

  const result = await CepService.lookup(cep);
  if (!result || !result.ok) return null;
  return normalizeIbge(result.value.ibge);
}
