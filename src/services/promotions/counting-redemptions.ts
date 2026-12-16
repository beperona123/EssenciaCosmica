import { db } from '@/prisma/db';
import type { OrderStatus } from '@/lib/constants/order-status';

/**
 * Definição única de quais usos contam para `usageLimit`/`usageLimitPerUser`,
 * compartilhada entre a avaliação consultiva (`PromotionService.evaluate`) e a recontagem travada em `createOrder`.
 * Pedidos `CANCELLED` deixam de contar (sem apagar histórico) para que pedidos não pagos não queimem o limite.
 */
export const NON_COUNTING_ORDER_STATUS: OrderStatus = 'CANCELLED';

export function redemptionCounts(orderStatus: OrderStatus): boolean {
  return orderStatus !== NON_COUNTING_ORDER_STATUS;
}

export interface CountingRedemptionRow {
  promotionId: string;
  userId: string;
}

// Sem promotionId retorna usos de todas as promoções limitadas (avaliação consultiva); com promotionId restringe à recontagem travada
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
