/**
 * A place name reduced for comparison: no accents, one apostrophe style,
 * hyphens read as spaces, lower case, single spaces. "Santa Bárbara d’Oeste"
 * equals " santa barbara d'oeste ", and "Embu Guaçu" equals "Embu-Guaçu".
 * Shared by the server's CEP check and the forms' autofill.
 */
export function normalizePlace(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’`´]/g, "'")
    .replace(/[-‐‑–—]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
