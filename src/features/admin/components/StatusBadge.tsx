'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { Typography } from '@/reusable/ui/typography';
import { OrderStatus, ORDER_STATUS_LABELS, ORDER_STATUS_SEVERITY } from '@/lib/constants/order-status';

type StatusVariant =
  | OrderStatus
  | 'DRAFT'
  | 'PRE_SALE'
  | 'ACTIVE'
  | 'SOLD_OUT'
  | 'active'
  | 'inactive'
  | 'PERCENTAGE'
  | 'FIXED';

/**
 * Admin status pills.
 *
 * Order statuses follow the semantic severity palette from `admin-ui-consistency`:
 * the colour is drawn from the design-system `success` / `error` / `warning` /
 * `info` tokens, keyed off `ORDER_STATUS_SEVERITY[status]`. The two pre-fulfilment
 * happy-path stages (`PAYMENT_APPROVED`, `SEPARATING`) read as neutral on the
 * admin badge even though their buyer-timeline severity is `success` / `info` —
 * see design.md D3 for the reconciliation. `CANCELLED` / `REPLACED` (the
 * `cancelled` severity family) render with the `error` token.
 *
 * Non-order badges (batch / promotion states) keep the monochrome `umber`
 * treatment — a filled pill for the "settled / positive" states, an outlined
 * pill for everything else. No Tailwind palette colours or hex literals.
 */
const STATUS_LABELS: Record<StatusVariant, string> = {
  DRAFT: 'Rascunho',
  PRE_SALE: 'Pré-venda',
  ACTIVE: 'Ativo',
  SOLD_OUT: 'Esgotado',
  ...ORDER_STATUS_LABELS,
  active: 'Ativa',
  inactive: 'Inativa',
  PERCENTAGE: 'Percentual',
  FIXED: 'Valor Fixo',
};

const SOLID_STATUSES = new Set<StatusVariant>(['ACTIVE', 'active']);

/**
 * Order statuses whose admin badge is neutral despite a coloured buyer-side
 * severity (design.md D3).
 */
const NEUTRAL_ORDER_STATUSES = new Set<OrderStatus>(['PAYMENT_APPROVED', 'SEPARATING']);

/** `ORDER_STATUS_SEVERITY` value → semantic token triple for the admin badge. */
const SEVERITY_CLASSES: Record<string, string> = {
  cancelled: 'border-error bg-error-container text-error-on-surface',
  warning: 'border-warning bg-warning-container text-warning-on-surface',
  success: 'border-success bg-success-container text-success-on-surface',
  info: 'border-info bg-info-container text-info-on-surface',
};

const NEUTRAL_OUTLINE = 'border-umber bg-transparent text-umber';
const NEUTRAL_SOLID = 'border-umber bg-umber text-[color:var(--color-text-on-image-dark)]';

function badgeClasses(status: StatusVariant | string): string {
  if (Object.prototype.hasOwnProperty.call(ORDER_STATUS_SEVERITY, status)) {
    const orderStatus = status as OrderStatus;
    if (NEUTRAL_ORDER_STATUSES.has(orderStatus)) return NEUTRAL_OUTLINE;
    return SEVERITY_CLASSES[ORDER_STATUS_SEVERITY[orderStatus]] ?? NEUTRAL_OUTLINE;
  }
  return SOLID_STATUSES.has(status as StatusVariant) ? NEUTRAL_SOLID : NEUTRAL_OUTLINE;
}

interface StatusBadgeProps {
  status: StatusVariant | string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const label = STATUS_LABELS[status as StatusVariant] ?? status;

  return (
    <Typography
      as="span"
      variant="label"
      color="light-bg"
      data-badge
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium normal-case tracking-normal',
        badgeClasses(status),
        className,
      )}
    >
      {label}
    </Typography>
  );
}
