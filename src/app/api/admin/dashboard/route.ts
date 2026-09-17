import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachWeekOfInterval,
  endOfDay,
  format,
  startOfDay,
  subDays,
} from 'date-fns';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import {
  salesByBucket,
  topProductsInRange,
  unitsSoldInRange,
} from '@/services/admin/dashboard-metrics.service';

const UNPAID = 'AWAITING_PAYMENT';
const SETTLED_STATUSES = ['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED'] as const;
const MAX_SPAN_DAYS = 366;
const WEEK_BUCKET_THRESHOLD_DAYS = 60;
const DEFAULT_SPAN_DAYS = 30;

const rangeSchema = z
  .object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() })
  .refine((v) => (v.from === undefined) === (v.to === undefined), {
    message: 'Informe "from" e "to" juntos.',
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: '"from" deve ser anterior ou igual a "to".',
  })
  .refine(
    (v) => !v.from || !v.to || differenceInCalendarDays(v.to, v.from) <= MAX_SPAN_DAYS,
    { message: `O período não pode exceder ${MAX_SPAN_DAYS} dias.` },
  );

function resolveRange(from?: Date, to?: Date) {
  const end = endOfDay(to ?? new Date());
  const start = startOfDay(from ?? subDays(end, DEFAULT_SPAN_DAYS));
  const bucket: 'day' | 'week' =
    differenceInCalendarDays(end, start) > WEEK_BUCKET_THRESHOLD_DAYS ? 'week' : 'day';
  return { start, end, bucket };
}

const dayKey = (d: Date | string) => format(new Date(d), 'yyyy-MM-dd');

// The ORM exposes `count()` only through `aggregate(...)` — a bare `.count()`
// terminal is reserved for `include()` reducers. Analytics the query builder
// cannot express (`date_trunc` bucketing, multi-table roll-ups) live in
// `@/services/admin/dashboard-metrics.service` (see `admin-data-access`).

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const parsed = rangeSchema.safeParse({
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
  });
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Período inválido.');
  }

  const { start, end, bucket } = resolveRange(parsed.data.from, parsed.data.to);
  const range = { start, end };
  const now = new Date();

  // --- Always-current "action required" block (never date-filtered) ---
  const [orderStatus, batchStatus, lowStockAgg, promoExpiringAgg, recent] =
    await Promise.all([
      db.orm.public.Order.groupBy('status').aggregate((a) => ({ count: a.count() })),
      db.orm.public.Batch.groupBy('status').aggregate((a) => ({ count: a.count() })),
      db.orm.public.Batch
        .where((b) => b.status.eq('ACTIVE'))
        .where((b) => b.availableQuantity.lte(5))
        .aggregate((a) => ({ count: a.count() })),
      db.orm.public.Promotion
        .where((p) => p.isActive.eq(true))
        .where((p) => p.expirationDate.gte(now))
        .where((p) => p.expirationDate.lte(addDays(now, 7)))
        .aggregate((a) => ({ count: a.count() })),
      db.orm.public.Order.orderBy((o) => o.createdAt.desc()).limit(5).all(),
    ]);

  const orderCount = (s: string) =>
    orderStatus.find((r) => r.status === s)?.count ?? 0;
  const batchCount = (s: string) =>
    batchStatus.find((r) => r.status === s)?.count ?? 0;

  const actionRequired = {
    ordersToShip: orderCount('PAYMENT_APPROVED'),
    ordersInProduction: orderCount('SEPARATING'),
    ordersAwaitingPayment: orderCount(UNPAID),
    lowStockBatches: lowStockAgg.count,
    soldOutBatches: batchCount('SOLD_OUT'),
    draftBatches: batchCount('DRAFT'),
    promotionsExpiringSoon: promoExpiringAgg.count,
  };

  const recentUserIds = [...new Set(recent.map((o) => o.userId))];
  const recentUsers = recentUserIds.length
    ? await db.orm.public.User.where((u) => u.id.in(recentUserIds)).select('id', 'name').all()
    : [];
  const nameById = new Map(recentUsers.map((u) => [u.id, u.name]));
  const recentOrders = recent.map((o) => ({
    id: o.id,
    status: o.status,
    total: Number(o.total),
    createdAt: o.createdAt,
    customerName: nameById.get(o.userId) ?? 'Desconhecido',
  }));

  // --- Date-filtered performance block ---
  const inRange = () =>
    db.orm.public.Order.where((o) => o.createdAt.gte(start)).where((o) => o.createdAt.lte(end));
  // A re-created order's total is already counted through its parent (see
  // `order-recreation` spec "A re-created order is excluded from revenue
  // metrics") — excluded from both the paid-order count and revenue sum so
  // `averageOrderValue` isn't diluted either.
  const paidInRange = () =>
    inRange().where((o) => o.status.in(SETTLED_STATUSES)).where((o) => o.paidViaRecreation.eq(false));

  const [ordersAgg, paidAgg, revenueAgg, newCustomersAgg] = await Promise.all([
    inRange().aggregate((a) => ({ count: a.count() })),
    paidInRange().aggregate((a) => ({ count: a.count() })),
    paidInRange().aggregate((a) => ({ sum: a.sum('total') })),
    db.orm.public.User
      .where((u) => u.role.eq('CUSTOMER'))
      .where((u) => u.createdAt.gte(start))
      .where((u) => u.createdAt.lte(end))
      .aggregate((a) => ({ count: a.count() })),
  ]);

  const ordersInRange = ordersAgg.count;
  const paidOrders = paidAgg.count;
  const newCustomers = newCustomersAgg.count;
  const revenue = Number(revenueAgg.sum ?? 0);

  const [unitsSold, salesRows, topProducts] = await Promise.all([
    unitsSoldInRange(range),
    salesByBucket(range, bucket),
    topProductsInRange(range),
  ]);

  const salesByKey = new Map(
    salesRows.map((r) => [dayKey(r.bucket), { revenue: r.revenue, orders: r.orders }]),
  );
  const bucketStarts =
    bucket === 'week'
      ? eachWeekOfInterval({ start, end }, { weekStartsOn: 1 })
      : eachDayOfInterval({ start, end });
  const sales = bucketStarts.map((d) => {
    const hit = salesByKey.get(dayKey(d));
    return {
      date: startOfDay(d).toISOString(),
      revenue: hit?.revenue ?? 0,
      orders: hit?.orders ?? 0,
    };
  });

  return NextResponse.json(
    {
      actionRequired,
      recentOrders,
      period: { from: start.toISOString(), to: end.toISOString(), bucket },
      kpis: {
        revenue,
        orders: ordersInRange,
        averageOrderValue: paidOrders > 0 ? revenue / paidOrders : 0,
        unitsSold,
        newCustomers,
      },
      charts: { sales, topProducts },
    },
    { status: 200 },
  );
});
