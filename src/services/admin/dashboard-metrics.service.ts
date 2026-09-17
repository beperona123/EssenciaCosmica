import { format } from 'date-fns';
import { db } from '@/prisma/db';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';

/**
 * Analytics aggregates for the admin dashboard that the `db.orm` query builder
 * cannot express — `date_trunc` bucketing and multi-table `GROUP BY` / `LIMIT`
 * rollups. Kept here, behind a service, rather than inline in the route: see
 * `openspec/specs/admin-data-access/spec.md`. Every request-derived value is a
 * bound parameter in the `db.raw.sql` tagged template.
 */

export interface DashboardDateRange {
  readonly start: Date;
  readonly end: Date;
}

export type DashboardBucket = 'day' | 'week';

export interface SalesBucketRow {
  /** Raw `date_trunc(...)::text` bucket start, e.g. `2026-09-01 00:00:00`. */
  readonly bucket: string;
  readonly revenue: number;
  readonly orders: number;
}

export interface TopProductRow {
  readonly productId: string;
  readonly name: string;
  readonly units: number;
  readonly revenue: number;
}

const pgStamp = (d: Date) => format(d, 'yyyy-MM-dd HH:mm:ss');

/** Total units on non-`AWAITING_PAYMENT` orders in the range. */
export async function unitsSoldInRange({ start, end }: DashboardDateRange): Promise<number> {
  const plan = db.raw.sql`
    SELECT COALESCE(SUM(oi.quantity), 0)::int AS units
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    WHERE o."createdAt" >= ${pgStamp(start)}::timestamp
      AND o."createdAt" <= ${pgStamp(end)}::timestamp
      AND o.status IN ('PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED')
  `.returnsRow({ units: 'pg/int4@1' }).build();

  const rows = await db.runtime().query(plan);
  return Number(rows[0]?.units ?? 0);
}

/** Revenue (paid only) and order count per `date_trunc` bucket, ascending. */
export async function salesByBucket(
  { start, end }: DashboardDateRange,
  bucket: DashboardBucket,
): Promise<SalesBucketRow[]> {
  const plan = db.raw.sql`
    SELECT date_trunc(${bucket}, o."createdAt")::text AS bucket,
           COALESCE(SUM(CASE WHEN o.status IN ('PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED') THEN o.total ELSE 0 END), 0)::numeric AS revenue,
           COUNT(*)::int AS orders
    FROM "Order" o
    WHERE o."createdAt" >= ${pgStamp(start)}::timestamp
      AND o."createdAt" <= ${pgStamp(end)}::timestamp
      AND o."paidViaRecreation" = false
    GROUP BY 1
    ORDER BY 1
  `.returnsRow({ bucket: 'pg/text@1', revenue: 'pg/numeric@1', orders: 'pg/int4@1' }).build();

  const rows = await db.runtime().query(plan);
  return rows.map((r) => ({ bucket: r.bucket, revenue: Number(r.revenue), orders: r.orders }));
}

/** Top 5 products by units on non-`AWAITING_PAYMENT` orders in the range. */
export async function topProductsInRange({ start, end }: DashboardDateRange): Promise<TopProductRow[]> {
  const plan = db.raw.sql`
    SELECT oi."productId" AS "productId",
           p.name AS name,
           COALESCE(SUM(oi.quantity), 0)::int AS units,
           COALESCE(SUM(oi.quantity * oi.price), 0)::numeric AS revenue
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    JOIN "Product" p ON p.id = oi."productId"
    WHERE o."createdAt" >= ${pgStamp(start)}::timestamp
      AND o."createdAt" <= ${pgStamp(end)}::timestamp
      AND o.status IN ('PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED')
      AND o."paidViaRecreation" = false
    GROUP BY oi."productId", p.name
    ORDER BY units DESC
    LIMIT 5
  `.returnsRow({
    productId: 'pg/text@1',
    name: 'pg/text@1',
    units: 'pg/int4@1',
    revenue: 'pg/numeric@1',
  }).build();

  const rows = await db.runtime().query(plan);
  return rows.map((r) => ({
    productId: r.productId,
    name: r.name,
    units: r.units,
    revenue: Number(r.revenue),
  }));
}
