import type {
  AppliedPromotion,
  EvalInput,
  EvalResult,
  PromotionInput,
  RedemptionCounts,
  RejectedCoupon,
} from './promotions.types';

/** Round a monetary value to two decimal places. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

/**
 * Pure promotion evaluation: decide which promotions apply to a cart and how
 * much each one takes off. All I/O (loading promotions, counting redemptions)
 * is the caller's job — see `PromotionService.evaluate`.
 *
 * Contract: `specs/promotions-enforcement/spec.md`.
 */
export function computeApplicablePromotions(
  input: EvalInput,
  promotions: readonly PromotionInput[],
  redemptions: RedemptionCounts,
): EvalResult {
  const subtotal = round2(
    input.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
  );
  const totalUnits = input.lines.reduce((sum, line) => sum + line.quantity, 0);
  const enteredCodes = new Set(input.enteredCodes.map(normalizeCode));

  const lineTotalFor = (productId: string | null): number =>
    productId === null
      ? 0
      : round2(
          input.lines
            .filter((l) => l.productId === productId)
            .reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
        );

  const unitsOf = (productId: string | null): number =>
    productId === null
      ? 0
      : input.lines.filter((l) => l.productId === productId).reduce((s, l) => s + l.quantity, 0);

  const isTypedCoupon = (p: PromotionInput): boolean =>
    !p.isAutomatic && !!p.code && enteredCodes.has(normalizeCode(p.code));

  const isExpired = (p: PromotionInput): boolean =>
    p.expirationDate !== null && input.now.getTime() > p.expirationDate.getTime();

  const isCandidate = (p: PromotionInput): boolean => {
    if (!p.isActive) return false;
    if (isExpired(p)) return false;
    return p.isAutomatic || isTypedCoupon(p);
  };

  /** The first unmet condition of a candidate, or `null` when it is eligible. */
  const unmetCondition = (p: PromotionInput): Pick<RejectedCoupon, 'reason' | 'threshold'> | null => {
    if (p.minimumSubtotal !== null && subtotal < p.minimumSubtotal) {
      return { reason: 'MINIMUM_SUBTOTAL', threshold: p.minimumSubtotal };
    }

    if (p.targetType === 'SPECIFIC_PRODUCT') {
      const units = unitsOf(p.targetProductId);
      if (units <= 0) return { reason: 'MINIMUM_QUANTITY', threshold: Math.max(1, p.minimumQuantity ?? 1) };
      if (p.minimumQuantity !== null && units < p.minimumQuantity) {
        return { reason: 'MINIMUM_QUANTITY', threshold: p.minimumQuantity };
      }
    } else if (p.minimumQuantity !== null && totalUnits < p.minimumQuantity) {
      return { reason: 'MINIMUM_QUANTITY', threshold: p.minimumQuantity };
    }

    const globalCount = redemptions.global[p.id] ?? 0;
    if (p.usageLimit !== null && globalCount >= p.usageLimit) {
      return { reason: 'USAGE_LIMIT', threshold: p.usageLimit };
    }

    if (p.usageLimitPerUser !== null) {
      if (input.userId === null) return { reason: 'USAGE_LIMIT', threshold: p.usageLimitPerUser };
      const userCount = redemptions.perUser[p.id] ?? 0;
      if (userCount >= p.usageLimitPerUser) return { reason: 'USAGE_LIMIT', threshold: p.usageLimitPerUser };
    }

    return null;
  };

  const isEligible = (p: PromotionInput): boolean => unmetCondition(p) === null;

  // Only a typed code of an existing, active coupon is explained; anything else stays silent.
  const rejected: RejectedCoupon[] = [];
  for (const p of promotions) {
    if (!p.isActive || !isTypedCoupon(p)) continue;
    const unmet = isExpired(p) ? { reason: 'EXPIRED' as const, threshold: null } : unmetCondition(p);
    if (unmet) rejected.push({ code: p.code as string, ...unmet });
  }

  const rawAmount = (p: PromotionInput): number => {
    const base = p.targetType === 'SPECIFIC_PRODUCT' ? lineTotalFor(p.targetProductId) : subtotal;
    const amount = p.discountType === 'PERCENTAGE' ? (base * p.value) / 100 : Math.min(p.value, base);
    return round2(Math.max(0, amount));
  };

  const byPriority = (a: PromotionInput, b: PromotionInput): number => {
    const byDate = a.createdAt.getTime() - b.createdAt.getTime();
    if (byDate !== 0) return byDate;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };

  const scored = promotions
    .filter((p) => isCandidate(p) && isEligible(p))
    .sort(byPriority)
    .map((p) => ({ promotion: p, amount: rawAmount(p) }))
    .filter((entry) => entry.amount > 0);

  const stackable = scored.filter((e) => e.promotion.stackable);
  const nonStackable = scored.filter((e) => !e.promotion.stackable);

  const stackedTotal = round2(stackable.reduce((sum, e) => sum + e.amount, 0));

  let bestExclusive: (typeof scored)[number] | null = null;
  for (const entry of nonStackable) {
    if (bestExclusive === null || entry.amount > bestExclusive.amount) bestExclusive = entry;
  }

  const chosen =
    bestExclusive !== null && bestExclusive.amount > stackedTotal ? [bestExclusive] : stackable;

  const rawSum = round2(chosen.reduce((sum, e) => sum + e.amount, 0));

  let finals: number[];
  if (rawSum <= subtotal || rawSum === 0) {
    finals = chosen.map((e) => e.amount);
  } else {
    const factor = subtotal / rawSum;
    let accumulated = 0;
    finals = chosen.map((e, i) => {
      if (i < chosen.length - 1) {
        const scaledValue = round2(e.amount * factor);
        accumulated += scaledValue;
        return scaledValue;
      }
      return round2(subtotal - accumulated);
    });
  }

  const applied: AppliedPromotion[] = chosen.map((e, i) => ({
    promotionId: e.promotion.id,
    code: e.promotion.code,
    name: e.promotion.name,
    discountType: e.promotion.discountType,
    value: e.promotion.value,
    targetType: e.promotion.targetType,
    appliedAmount: finals[i],
  }));

  return { applied, rejected, totalDiscount: round2(finals.reduce((sum, n) => sum + n, 0)) };
}
