import { z } from 'zod';

// Espelha os enums DiscountType e PromotionTargetType de src/prisma/contract.prisma
export const DISCOUNT_TYPES = ['PERCENTAGE', 'FIXED'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];
export const discountTypeSchema = z.enum(DISCOUNT_TYPES);

export const PROMOTION_TARGET_TYPES = ['CART_TOTAL', 'SPECIFIC_PRODUCT'] as const;
export type PromotionTargetType = (typeof PROMOTION_TARGET_TYPES)[number];
export const promotionTargetTypeSchema = z.enum(PROMOTION_TARGET_TYPES);
