import type { DiscountType, PromotionTargetType } from '@/lib/constants/promotion';

export interface CartLine {
  readonly productId: string;
  readonly unitPrice: number;
  readonly quantity: number;
}

// Shape livre de tipos Prisma para o motor puro (colunas Numeric já convertidas em number)
export interface PromotionInput {
  readonly id: string;
  readonly name: string;
  readonly code: string | null;
  readonly isAutomatic: boolean;
  readonly discountType: DiscountType;
  readonly value: number;
  readonly targetType: PromotionTargetType;
  readonly targetProductId: string | null;
  readonly minimumSubtotal: number | null;
  readonly minimumQuantity: number | null;
  readonly usageLimit: number | null;
  readonly usageLimitPerUser: number | null;
  readonly stackable: boolean;
  readonly isActive: boolean;
  readonly expirationDate: Date | null;
  readonly createdAt: Date;
}

export interface RedemptionCounts {
  readonly global: Readonly<Record<string, number>>;
  readonly perUser: Readonly<Record<string, number>>;
}

export interface EvalInput {
  readonly lines: readonly CartLine[];
  readonly userId: string | null;
  readonly enteredCodes: readonly string[];
  readonly now: Date;
}

export interface AppliedPromotion {
  readonly promotionId: string;
  readonly code: string | null;
  readonly name: string;
  readonly discountType: DiscountType;
  readonly value: number;
  readonly targetType: PromotionTargetType;
  readonly appliedAmount: number;
}

export type CouponRejectionReason = 'MINIMUM_SUBTOTAL' | 'MINIMUM_QUANTITY' | 'USAGE_LIMIT' | 'EXPIRED';

export interface RejectedCoupon {
  readonly code: string;
  readonly reason: CouponRejectionReason;
  // Limite não atingido (R$, unidades ou usos); null quando EXPIRED
  readonly threshold: number | null;
}

export interface EvalResult {
  readonly applied: readonly AppliedPromotion[];
  // Apenas cupons existentes e ativos recusados; códigos desconhecidos nunca são listados
  readonly rejected: readonly RejectedCoupon[];
  readonly totalDiscount: number;
}
