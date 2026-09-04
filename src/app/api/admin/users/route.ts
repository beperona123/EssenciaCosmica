import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { db } from '@/prisma/db';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const q = searchParams.get('q')?.trim() ?? '';

  const all = await db.orm.public.User.where({ role: 'CUSTOMER' }).orderBy((u) => u.createdAt.desc()).all();

  const filtered = q
    ? all.filter(
        (u) =>
          u.name.toLowerCase().includes(q.toLowerCase()) ||
          u.email.toLowerCase().includes(q.toLowerCase())
      )
    : all;

  const total = filtered.length;
  const data = filtered.slice((page - 1) * limit, page * limit);

  // Count orders per user
  const enriched = await Promise.all(
    data.map(async (u) => {
      const orders = await db.orm.public.Order.where({ userId: u.id }).all();
      return { ...u, orderCount: orders.length };
    })
  );

  return NextResponse.json({ data: enriched, total, page, limit }, { status: 200 });
});
