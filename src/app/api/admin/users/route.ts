import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { db } from '@/prisma/db';
import { or } from '@prisma/orm-postgres/orm-client';
import { toPublicUser } from '@/features/admin/lib/publicUser';

/** Escape LIKE/ILIKE metacharacters so `q` matches as a literal substring. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, '\\$&')}%`;
}

/**
 * Paginated, `q`-filterable customer list. The `role = 'CUSTOMER'` filter, the
 * `name`/`email` `ILIKE` search, `createdAt desc` ordering (see `list-pagination`),
 * the total count, and the `LIMIT`/`OFFSET` page window are all evaluated by the
 * database — a large customer base never loads every row into the route. Order
 * counts for the page are a single grouped aggregate, not one query per row.
 *
 * Contract: `openspec/specs/admin-customers/spec.md`.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20));
  const q = searchParams.get('q')?.trim() ?? '';
  const offset = (page - 1) * limit;

  let query = db.orm.public.User
    .where((u) => u.role.eq('CUSTOMER'))
    .orderBy((u) => u.createdAt.desc());
  if (q) {
    const pattern = likePattern(q);
    query = query.where((u) => or(u.name.ilike(pattern), u.email.ilike(pattern)));
  }

  const { count: total } = await query.aggregate((a) => ({ count: a.count() }));
  const rows = await query.limit(limit).offset(offset).all();

  const pageUserIds = rows.map((u) => u.id);
  const orderCounts = pageUserIds.length
    ? await db.orm.public.Order
        .where((o) => o.userId.in(pageUserIds))
        .groupBy('userId')
        .aggregate((a) => ({ count: a.count() }))
    : [];
  const countByUserId = new Map(orderCounts.map((r) => [r.userId, r.count]));

  const data = rows.map((u) => ({
    ...toPublicUser(u),
    orderCount: countByUserId.get(u.id) ?? 0,
  }));

  return NextResponse.json({ data, total, page, limit }, { status: 200 });
});
