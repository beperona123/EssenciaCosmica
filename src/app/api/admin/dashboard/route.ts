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

const UNPAID = 'AWAITING_PAYMENT';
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
const pgStamp = (d: Date) => format(d, 'yyyy-MM-dd HH:mm:ss');

// The ORM exposes `count()` only through `aggregate(...)` — a bare `.count()`
// terminal is reserved for `include()` reducers.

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
  const now = new Date();
  const runtime = db.runtime();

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
    ordersInProduction: orderCount('PRODUCING'),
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
  const paidInRange = () => inRange().where((o) => o.status.neq(UNPAID));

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

  const unitsPlan = db.raw.sql`
    SELECT COALESCE(SUM(oi.quantity), 0)::int AS units
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    WHERE o."createdAt" >= ${pgStamp(start)}::timestamp
      AND o."createdAt" <= ${pgStamp(end)}::timestamp
      AND o.status <> ${UNPAID}
  `.returnsRow({ units: 'pg/int4@1' }).build();

  const salesPlan = db.raw.sql`
    SELECT date_trunc(${bucket}, o."createdAt")::text AS bucket,
           COALESCE(SUM(CASE WHEN o.status <> ${UNPAID} THEN o.total ELSE 0 END), 0)::numeric AS revenue,
           COUNT(*)::int AS orders
    FROM "Order" o
    WHERE o."createdAt" >= ${pgStamp(start)}::timestamp
      AND o."createdAt" <= ${pgStamp(end)}::timestamp
    GROUP BY 1
    ORDER BY 1
  `.returnsRow({ bucket: 'pg/text@1', revenue: 'pg/numeric@1', orders: 'pg/int4@1' }).build();

  const topPlan = db.raw.sql`
    SELECT oi."productId" AS "productId",
           p.name AS name,
           COALESCE(SUM(oi.quantity), 0)::int AS units,
           COALESCE(SUM(oi.quantity * oi.price), 0)::numeric AS revenue
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    JOIN "Product" p ON p.id = oi."productId"
    WHERE o."createdAt" >= ${pgStamp(start)}::timestamp
      AND o."createdAt" <= ${pgStamp(end)}::timestamp
      AND o.status <> ${UNPAID}
    GROUP BY oi."productId", p.name
    ORDER BY units DESC
    LIMIT 5
  `.returnsRow({
    productId: 'pg/text@1',
    name: 'pg/text@1',
    units: 'pg/int4@1',
    revenue: 'pg/numeric@1',
  }).build();

  const [unitsRows, salesRows, topRows] = await Promise.all([
    runtime.query(unitsPlan),
    runtime.query(salesPlan),
    runtime.query(topPlan),
  ]);

  const unitsSold = Number(unitsRows[0]?.units ?? 0);

  const salesByKey = new Map(
    salesRows.map((r) => [dayKey(r.bucket), { revenue: Number(r.revenue), orders: r.orders }]),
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

  const topProducts = topRows.map((r) => ({
    productId: r.productId,
    name: r.name,
    units: r.units,
    revenue: Number(r.revenue),
  }));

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
