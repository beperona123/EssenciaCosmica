/**
 * A place name reduced for comparison: no accents, one apostrophe style, lower
 * case, single spaces. "Santa Bárbara d’Oeste" and " santa barbara d'oeste "
 * compare equal. Shared by the server's CEP check and the forms' autofill.
 */
export function normalizePlace(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’`´]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
