import { z } from 'zod';

/**
 * Canonical `Promotion.discountType` values. Mirrors the `DiscountType` native
 * enum in `src/prisma/contract.prisma`; this module is the single source of
 * truth every write site and the enforcement engine share.
 */
export const DISCOUNT_TYPES = ['PERCENTAGE', 'FIXED'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];
export const discountTypeSchema = z.enum(DISCOUNT_TYPES);

/** Canonical `Promotion.targetType` values (mirrors the `PromotionTargetType` enum). */
export const PROMOTION_TARGET_TYPES = ['CART_TOTAL', 'SPECIFIC_PRODUCT'] as const;
export type PromotionTargetType = (typeof PROMOTION_TARGET_TYPES)[number];
export const promotionTargetTypeSchema = z.enum(PROMOTION_TARGET_TYPES);
