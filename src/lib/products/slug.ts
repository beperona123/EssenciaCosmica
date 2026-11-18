/** Storefront paths under `/produtos/` that a product slug must never take. */
export const RESERVED_SLUGS: readonly string[] = ['nao-encontrado'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` has the shape of a UUID (a legacy product id in a URL). */
export function isUuidShaped(value: string): boolean {
  return UUID.test(value);
}

/**
 * A name as a URL slug: no accents, lower case, runs of anything that is not a
 * letter or digit become one hyphen, no leading or trailing hyphen.
 * "Óleo Desejo" -> "oleo-desejo". Nothing usable left -> "produto".
 */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'produto' : slug;
}

/**
 * The slug for a new product: `slugify(name)`, or that with `-2`, `-3`, ...
 * until it is not in `taken`, is not reserved and is not UUID-shaped.
 */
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
