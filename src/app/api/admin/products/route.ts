import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { or } from '@prisma/orm-postgres/orm-client';
import crypto from 'crypto';
import { productCreateSchema } from '@/features/admin/schemas/product.schema';

/** Escape LIKE/ILIKE metacharacters so `q` matches as a literal substring. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, '\\$&')}%`;
}

/**
 * Paginated, `q`-filterable product list. The `name`/`category` `ILIKE` filter,
 * `createdAt desc` ordering (see `list-pagination`), the total count, and the
 * `LIMIT`/`OFFSET` page window are all evaluated by the database — a large
 * catalogue never loads every row into the route.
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
    query = query.where((p) => or(p.name.ilike(pattern), p.category.ilike(pattern)));
  }

  const { count: total } = await query.aggregate((a) => ({ count: a.count() }));
  const data = await query.limit(limit).offset(offset).all();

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
    category,
    tarotCard,
    subtitle,
    description,
    ingredients,
    volume,
    netWeight,
    fragrance,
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

  const product = await db.orm.public.Product.create({
    id: crypto.randomUUID(),
    name,
    category,
    tarotCard,
    subtitle: subtitle ?? null,
    description,
    ingredients,
    volume,
    netWeight,
    fragrance: fragrance ?? null,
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

  return NextResponse.json({ data: product }, { status: 201 });
});
