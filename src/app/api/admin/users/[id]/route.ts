import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError } from '@/lib/errors';
import { db } from '@/prisma/db';

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const user = await db.orm.public.User
    .where({ id })
    .include('addresses')
    .first();

  if (!user) throw new NotFoundError('Usuário não encontrado.');

  const orders = await db.orm.public.Order
    .where({ userId: id })
    .all();

  const sortedOrders = [...orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return NextResponse.json({ data: { ...user, orders: sortedOrders } }, { status: 200 });
});
