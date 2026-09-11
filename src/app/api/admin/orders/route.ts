import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { db } from '@/prisma/db';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const status = searchParams.get('status');
  const q = searchParams.get('q')?.trim() ?? '';

  const all = await db.orm.public.Order.orderBy((o) => o.createdAt.desc()).all();

  let filtered = all;
  if (status) filtered = filtered.filter((o) => o.status === status);
  if (q) {
    filtered = filtered.filter((o) =>
      o.id.toLowerCase().includes(q.toLowerCase())
    );
  }

  const total = filtered.length;
  const pageOrders = filtered.slice((page - 1) * limit, page * limit);

  // Best-effort: resolve any expired-unpaid order on this page before
  // serialising. `reconcileMany` never throws.
  const reconciled = await PaymentExpiryService.reconcileMany(pageOrders);
  const data = pageOrders.map((o, i) => ({ ...o, ...reconciled[i] }));

  // Attach user names
  const userIds = [...new Set(data.map((o) => o.userId))];
  const users = await Promise.all(
    userIds.map((uid) => db.orm.public.User.where({ id: uid }).first())
  );
  const userMap = Object.fromEntries(
    users.filter(Boolean).map((u) => [u!.id, u!.name])
  );

  const enriched = data.map((o) => ({ ...o, customerName: userMap[o.userId] ?? 'Desconhecido' }));

  return NextResponse.json({ data: enriched, total, page, limit }, { status: 200 });
});
