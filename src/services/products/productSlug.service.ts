import { db } from '@/prisma/db';
import { isUniqueViolation } from '@/lib/isUniqueViolation';
import { slugify, uniqueSlug } from '@/lib/products/slug';

// Slug deriva do nome com sufixo -2, -3 em colisão e nunca muda após a criação para preservar URLs públicas

type ProductCreateInput = Parameters<typeof db.orm.public.Product.create>[0];

// Em criações concorrentes com o mesmo nome, o índice único rejeita o perdedor que relê e retenta
const MAX_ATTEMPTS = 3;

export async function createProductWithUniqueSlug(input: Omit<ProductCreateInput, 'slug'> & { name: string }) {
  for (let attempt = 1; ; attempt += 1) {
    // slugify emite apenas [a-z0-9-], dispensando escape de LIKE
    const rows = await db.orm.public.Product.where((p) => p.slug.ilike(`${slugify(input.name)}%`)).all();
    const slug = uniqueSlug(input.name, new Set(rows.map((r) => r.slug)));
    try {
      return await db.orm.public.Product.create({ ...input, slug } as ProductCreateInput);
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isUniqueViolation(error, 'Product_slug_key')) throw error;
    }
  }
}
