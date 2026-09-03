'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { Typography } from '@/reusable/ui/typography';
import { ORDER_STATUS_LABELS } from '@/lib/constants/order-status';

type StatusVariant =
  | 'DRAFT'
  | 'PRE_SALE'
  | 'ACTIVE'
  | 'SOLD_OUT'
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_APPROVED'
  | 'PRODUCING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'active'
  | 'inactive'
  | 'PERCENTAGE'
  | 'FIXED';

/**
 * Admin status pills. Per the "Admin UI foundations" requirement every pill is
 * drawn with the near-black `umber` design-system token — a filled pill for the
 * "settled / positive" states and an outlined pill for everything else — so the
 * whole admin surface reads as one system. No Tailwind palette colours here.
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

const SOLID_STATUSES = new Set<StatusVariant>([
  'ACTIVE',
  'active',
  'DELIVERED',
  'PAYMENT_APPROVED',
]);

interface StatusBadgeProps {
  status: StatusVariant | string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const label = STATUS_LABELS[status as StatusVariant] ?? status;
  const solid = SOLID_STATUSES.has(status as StatusVariant);

  return (
    <Typography
      as="span"
      variant="label"
      color="light-bg"
      className={cn(
        'inline-flex items-center rounded-full border border-umber px-2.5 py-0.5 text-xs font-medium normal-case tracking-normal',
        solid ? 'bg-umber text-[color:var(--color-text-on-image-dark)]' : 'bg-transparent text-umber',
        className,
      )}
    >
      {label}
    </Typography>
  );
}
