import type { DiscountType, PromotionTargetType } from '@/lib/constants/promotion';
import type { EvalResult } from './promotions.types';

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

// Copia campos de snapshot imutáveis para sobreviver a edições ou exclusão futura da Promotion original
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
