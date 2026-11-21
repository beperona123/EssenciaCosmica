import type { DiscountType, PromotionTargetType } from '@/lib/constants/promotion';
import type { EvalResult } from './promotions.types';

/**
 * A row ready to be written to `OrderPromotion`. `customer-order-lifecycle`
 * feeds these into the order-creation transaction.
 */
export interface OrderPromotionCreateInput {
  readonly orderId: string;
  readonly promotionId: string | null;
  readonly code: string | null;
  readonly name: string;
  readonly discountType: DiscountType;
  readonly value: number;
  readonly targetType: PromotionTargetType;
  readonly appliedAmount: number;
}

/**
 * Turn an evaluation result into the immutable per-order snapshot rows. One row
 * per applied promotion; snapshot fields are copied verbatim so the record
 * survives later edits or deletion of the source `Promotion`.
 */
export function toOrderPromotionInputs(
  orderId: string,
  result: Pick<EvalResult, 'applied' | 'totalDiscount'>,
): OrderPromotionCreateInput[] {
  return result.applied.map((applied) => ({
    orderId,
    promotionId: applied.promotionId,
    code: applied.code,
    name: applied.name,
    discountType: applied.discountType,
    value: applied.value,
    targetType: applied.targetType,
    appliedAmount: applied.appliedAmount,
  }));
}
