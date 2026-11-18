import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { or } from '@prisma/orm-postgres/orm-client';
import crypto from 'crypto';
import { productCreateSchema } from '@/features/admin/schemas/product.schema';
import { assertActiveCategory } from '@/services/products/category.service';
import { createProductWithUniqueSlug } from '@/services/products/productSlug.service';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

/** Escape LIKE/ILIKE metacharacters so `q` matches as a literal substring. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, '\\$&')}%`;
}

/**
 * Paginated, `q`-filterable product list. The `name` / category-name `ILIKE` filter,
 * `createdAt desc` ordering (see `list-pagination`), the total count, and the
 * `LIMIT`/`OFFSET` page window are all evaluated by the database — a large
 * catalogue never loads every row into the route. Each row carries its
 * `categoryId` plus the related `Category.name` as the `category` display string.
 *
 * Contract: `openspec/specs/admin-products/spec.md`.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20));
  const q = searchParams.get('q')?.trim() ?? '';
  const offset = (page - 1) * limit;

  let query = db.orm.public.Product.orderBy((p) => p.createdAt.desc());
  if (q) {
    const pattern = likePattern(q);
    query = query.where((p) =>
      or(
        p.name.ilike(pattern),
        p.category.some((c) => c.name.ilike(pattern)),
      ),
    );
  }

  const { count: total } = await query.aggregate((a) => ({ count: a.count() }));
  const rows = await query.include('category').limit(limit).offset(offset).all();
  // `include('category')`'s relation type is weaker than a direct Category
  // query's — narrowed to the one field flattened onto each row.
  const data = rows.map((row) => ({ ...row, category: (row.category as { name: string }).name }));

  return NextResponse.json({ data, total, page, limit }, { status: 200 });
});

/**
 * Create a product from its descriptive fields. `price` and `stock` are
 * defaulted to 0 — they are managed through the `admin-batches` capability.
 *
 * Contract: `openspec/specs/admin-products/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = productCreateSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
  }

  const {
    name,
    categoryId,
    subtitle,
    description,
    ingredients,
    volume,
    netWeight,
    ritualGuidance,
    aromaNotesJson,
    ritualPrePhrase,
    ritualPhrase,
    ritualComplementaryText,
    precautions,
    compositionInci,
    weightGrams,
    heightMm,
    widthMm,
    lengthMm,
    ncm,
    cfop,
    originCode,
    unidadeComercial,
  } = parsed.data;

  const category = await assertActiveCategory(categoryId);
  if (!category.ok) throw category.error;

  const product = await createProductWithUniqueSlug({
    id: crypto.randomUUID(),
    name,
    categoryId,
    tarotCard: '',
    subtitle: subtitle ?? null,
    description,
    ingredients,
    volume,
    netWeight,
    fragrance: null,
    ritualGuidance,
    aromaNotesJson,
    ritualPrePhrase,
    ritualPhrase,
    ritualComplementaryText,
    precautions,
    compositionInci,
    weightGrams,
    heightMm,
    widthMm,
    lengthMm,
    ncm,
    cfop,
    originCode,
    unidadeComercial,
    price: 0,
    stock: 0,
    updatedAt: new Date(),
  });

  await invalidateCatalog(product.id);

  return NextResponse.json({ data: product }, { status: 201 });
});
