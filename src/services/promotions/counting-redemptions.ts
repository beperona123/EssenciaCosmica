import { db } from '@/prisma/db';
import type { OrderStatus } from '@/lib/constants/order-status';

/**
 * Which promotion redemptions count toward `usageLimit` / `usageLimitPerUser`.
 *
 * A redemption reserves a use while its order awaits payment and is the
 * definitive use once the order is paid. It stops counting when the order is
 * cancelled (expiry, buyer, admin), so a use is never burned by an order that
 * was never paid. Rows are kept for history.
 *
 * This is the single definition: the advisory evaluation
 * (`PromotionService.evaluate`) and the locked recount inside `createOrder`
 * both read `countingRedemptionsPlan`, so they can never disagree.
 *
 * Contract: `openspec/specs/promotions-enforcement/spec.md`.
 */
export const NON_COUNTING_ORDER_STATUS: OrderStatus = 'CANCELLED';

export function redemptionCounts(orderStatus: OrderStatus): boolean {
  return orderStatus !== NON_COUNTING_ORDER_STATUS;
}

export interface CountingRedemptionRow {
  promotionId: string;
  userId: string;
}

/**
 * One query, one join: the counting redemptions of limited promotions.
 * `promotionId` narrows it to one promotion (the locked recount in
 * `createOrder`); omitted, it returns every limited promotion's rows (the
 * advisory evaluation). Only promotions with a limit ever get redemption rows.
 */
export function countingRedemptionsPlan(promotionId?: string) {
  const scope = promotionId ?? '';
  return db.raw.sql`
    SELECT r."promotionId" AS "promotionId", r."userId" AS "userId"
    FROM "PromotionRedemption" r
    JOIN "Order" o ON o.id = r."orderId"
    WHERE (${scope}::text = '' OR r."promotionId" = ${scope}::text)
      AND o.status <> ${NON_COUNTING_ORDER_STATUS}::"OrderStatus"
  `
    .returnsRow({ promotionId: 'pg/text@1', userId: 'pg/text@1' })
    .build();
}
