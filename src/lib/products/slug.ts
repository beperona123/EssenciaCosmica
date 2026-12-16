export const RESERVED_SLUGS: readonly string[] = ['nao-encontrado'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAUSIBLE_PRODUCT_REF = /^[a-zA-Z0-9_-]{1,200}$/;

export function isUuidShaped(value: string): boolean {
  return UUID.test(value);
}

// Rejeita NUL bytes e sintaxe inválida antes de chegar ao Postgres (erro UTF8 22021) ou criar tags lixo em 'use cache'
export function isPlausibleProductRef(value: string): boolean {
  return PLAUSIBLE_PRODUCT_REF.test(value);
}

export function slugify(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'produto' : slug;
}

export function uniqueSlug(name: string, taken: ReadonlySet<string>): string {
  const base = slugify(name);
  const usable = (candidate: string) =>
    !taken.has(candidate) && !RESERVED_SLUGS.includes(candidate) && !isUuidShaped(candidate);
  if (usable(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (usable(candidate)) return candidate;
  }
}
