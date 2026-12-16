import { db } from '@/prisma/db';

// Manter sincronizado com PAID_ORDER_STATUSES (@/lib/constants/order-status); REPLACED fica fora porque o substituto já conta a venda
export const UNITS_SOLD_STATUSES = ['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED'] as const;

export async function unitsSoldByProduct(): Promise<Map<string, number>> {
  const plan = db.raw.sql`
    SELECT oi."productId" AS "productId", COALESCE(SUM(oi.quantity), 0)::int AS units
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    WHERE oi."productId" IS NOT NULL
      AND o.status IN ('PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED')
    GROUP BY oi."productId"
  `
    .returnsRow({ productId: 'pg/text@1', units: 'pg/int4@1' })
    .build();

  const rows = await db.runtime().query(plan);
  const units = new Map<string, number>();
  for (const row of rows) {
    units.set(row.productId, Number(row.units));
  }
  return units;
}
