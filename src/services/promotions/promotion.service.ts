import { db } from '@/prisma/db';
import type { DiscountType, PromotionTargetType } from '@/lib/constants/promotion';
import { computeApplicablePromotions } from './compute';
import type { CartLine, EvalResult, PromotionInput, RedemptionCounts } from './promotions.types';

export interface EvaluateCartContext {
  readonly lines: readonly CartLine[];
  readonly userId: string | null;
  readonly enteredCodes: readonly string[];
}

function toNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

function toOptionalNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : toNumber(value);
}

interface PromotionRow {
  id: string;
  name: string;
  code: string | null;
  isAutomatic: boolean;
  discountType: string;
  value: unknown;
  targetType: string;
  targetProductId: string | null;
  minimumSubtotal: unknown;
  minimumQuantity: number | null;
  usageLimit: number | null;
  usageLimitPerUser: number | null;
  stackable: boolean;
  isActive: boolean;
  expirationDate: string | null;
  createdAt: string;
}

function toPromotionInput(row: PromotionRow): PromotionInput {
  return {
    id: row.id,
    name: row.name,
    code: row.code ?? null,
    isAutomatic: row.isAutomatic,
    discountType: row.discountType as DiscountType,
    value: toNumber(row.value),
    targetType: row.targetType as PromotionTargetType,
    targetProductId: row.targetProductId ?? null,
    minimumSubtotal: toOptionalNumber(row.minimumSubtotal),
    minimumQuantity: row.minimumQuantity ?? null,
    usageLimit: row.usageLimit ?? null,
    usageLimitPerUser: row.usageLimitPerUser ?? null,
    stackable: row.stackable,
    isActive: row.isActive,
    expirationDate: row.expirationDate ? new Date(row.expirationDate) : null,
    createdAt: new Date(row.createdAt),
  };
}

async function loadRedemptionCounts(
  promotionIds: readonly string[],
  userId: string | null,
): Promise<RedemptionCounts> {
  if (promotionIds.length === 0) return { global: {}, perUser: {} };

  const rows = await db.orm.public.PromotionRedemption
    .where((redemption) => redemption.promotionId.in([...promotionIds]))
    .select('promotionId', 'userId')
    .all();

  const global: Record<string, number> = {};
  const perUser: Record<string, number> = {};
  for (const row of rows) {
    global[row.promotionId] = (global[row.promotionId] ?? 0) + 1;
    if (userId !== null && row.userId === userId) {
      perUser[row.promotionId] = (perUser[row.promotionId] ?? 0) + 1;
    }
  }
  return { global, perUser };
}

export class PromotionService {
  /**
   * Evaluate every active promotion against a cart and return the applied
   * promotions with their computed discount. Advisory: the binding usage-limit
   * check happens inside the order-creation transaction (`customer-order-lifecycle`).
   *
   * Contract: `specs/promotions-enforcement/spec.md`.
   */
  static async evaluate(context: EvaluateCartContext): Promise<EvalResult> {
    const rows = (await db.orm.public.Promotion.where({ isActive: true }).all()) as PromotionRow[];
    const promotions = rows.map(toPromotionInput);
    const redemptions = await loadRedemptionCounts(
      promotions.map((promotion) => promotion.id),
      context.userId,
    );

    return computeApplicablePromotions(
      {
        lines: context.lines,
        userId: context.userId,
        enteredCodes: context.enteredCodes,
        now: new Date(),
      },
      promotions,
      redemptions,
    );
  }
}
