import React from 'react';
import { Typography } from '@/reusable/ui/typography';

export interface OrderPromotionLine {
  id: string;
  promotionId: string | null;
  code: string | null;
  name: string;
  discountType: string;
  value: number;
  targetType: string;
  appliedAmount: number;
}

const brl = (n: number) =>
  Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const promoRule = (type: string, value: number) =>
  type === 'PERCENTAGE' ? `${value}%` : brl(value);

/**
 * Itemised `OrderPromotion` breakdown for the admin order detail page: one row
 * per applied promotion (`name · code · type/value` → `−amount`) followed by a
 * discount total. Renders nothing when the order carries no promotions — the
 * page then shows no discount line at all (no zeroed aggregate).
 *
 * Emits bare `<Typography>` pairs so it drops straight into the parent
 * `grid-cols-2` info grid, matching the surrounding `InfoRow` rows. Follows the
 * admin UI foundations: shared `Typography` with `color="light-bg"`, `umber`
 * token for text and emphasis, no hardcoded colours.
 */
export function OrderPromotionBreakdown({
  promotions,
  discountTotal,
}: {
  promotions: OrderPromotionLine[];
  discountTotal: number;
}) {
  if (promotions.length === 0) return null;

  return (
    <>
      {promotions.map((promo) => (
        <React.Fragment key={promo.id}>
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/60">
            {[promo.name, promo.code, promoRule(promo.discountType, promo.value)]
              .filter(Boolean)
              .join(' · ')}
          </Typography>
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            {`−${brl(promo.appliedAmount)}`}
          </Typography>
        </React.Fragment>
      ))}
      <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
        Desconto total
      </Typography>
      <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
        {`−${brl(discountTotal)}`}
      </Typography>
    </>
  );
}
