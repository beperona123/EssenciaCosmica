import type { DiscountType, PromotionTargetType } from '@/lib/constants/promotion';

/** One line of the cart the engine evaluates against. */
export interface CartLine {
  readonly productId: string;
  readonly unitPrice: number;
  readonly quantity: number;
}

/**
 * A `Promotion` record shaped for the pure engine — framework-independent, no
 * Prisma types. `value`, `minimumSubtotal` are plain numbers (the service layer
 * converts the `Numeric` columns).
 */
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

/**
 * Redemption counts injected by the caller so the engine stays pure.
 * `global[promotionId]` — total redemptions across all users.
 * `perUser[promotionId]` — redemptions by the buyer being evaluated.
 */
export interface RedemptionCounts {
  readonly global: Readonly<Record<string, number>>;
  readonly perUser: Readonly<Record<string, number>>;
}

/** Everything about the buyer + cart the engine needs. */
export interface EvalInput {
  readonly lines: readonly CartLine[];
  readonly userId: string | null;
  readonly enteredCodes: readonly string[];
  readonly now: Date;
}

/** One promotion the engine decided to apply, with a full point-in-time snapshot. */
export interface AppliedPromotion {
  readonly promotionId: string;
  readonly code: string | null;
  readonly name: string;
  readonly discountType: DiscountType;
  readonly value: number;
  readonly targetType: PromotionTargetType;
  readonly appliedAmount: number;
}

export interface EvalResult {
  readonly applied: readonly AppliedPromotion[];
  readonly totalDiscount: number;
}
