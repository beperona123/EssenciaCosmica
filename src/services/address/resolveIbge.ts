import { CepService } from './cep.service';

const IBGE_CODE_RE = /^\d{7}$/;

export function normalizeIbge(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  return trimmed && IBGE_CODE_RE.test(trimmed) ? trimmed : null;
}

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
