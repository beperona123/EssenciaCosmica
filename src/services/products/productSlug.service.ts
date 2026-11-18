import { db } from '@/prisma/db';
import { isUniqueViolation } from '@/lib/isUniqueViolation';
import { slugify, uniqueSlug } from '@/lib/products/slug';

/**
 * Product creation that also assigns the product's slug (spec `product-slugs`).
 * The slug comes from the name, gets `-2`, `-3` ... on collision, and is never
 * changed afterwards: public URLs must keep working after a rename.
 */

type ProductCreateInput = Parameters<typeof db.orm.public.Product.create>[0];

/** Two concurrent creates of the same name can pick the same slug; the unique index rejects the loser, who re-reads and retries. */
const MAX_ATTEMPTS = 3;

export async function createProductWithUniqueSlug(input: Omit<ProductCreateInput, 'slug'> & { name: string }) {
  for (let attempt = 1; ; attempt += 1) {
    // `slugify` only emits [a-z0-9-], so the prefix needs no LIKE escaping.
    const rows = await db.orm.public.Product.where((p) => p.slug.ilike(`${slugify(input.name)}%`)).all();
    const slug = uniqueSlug(input.name, new Set(rows.map((r) => r.slug)));
    try {
      return await db.orm.public.Product.create({ ...input, slug } as ProductCreateInput);
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isUniqueViolation(error, 'Product_slug_key')) throw error;
    }
  }
}
