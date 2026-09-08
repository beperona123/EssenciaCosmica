import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { toPublicUser } from '@/features/admin/lib/publicUser';

/**
 * Customer detail for support: the customer's own contact fields (never their
 * credential material — see `toPublicUser`), their addresses, and their orders
 * newest first. Unknown id → 404.
 *
 * Contract: `openspec/specs/admin-customers/spec.md`.
 */
export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const user = await db.orm.public.User
    .where({ id })
    .include('addresses')
    .first();

  if (!user || user.role !== 'CUSTOMER') throw new NotFoundError('Usuário não encontrado.');

  const orders = await db.orm.public.Order
    .where({ userId: id })
    .all();

  const sortedOrders = [...orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return NextResponse.json(
    { data: { ...toPublicUser(user), addresses: user.addresses ?? [], orders: sortedOrders } },
    { status: 200 },
  );
});
