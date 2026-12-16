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
 * Pills de status do admin: pedidos usam tokens semânticos via `ORDER_STATUS_SEVERITY`
 * (exceto `PAYMENT_APPROVED` e `SEPARATING`, mantidos neutros no admin); demais entidades usam paleta monocromática `umber`.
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

// Status de pedido mantidos neutros no badge admin apesar da severidade colorida na linha do tempo do cliente
const NEUTRAL_ORDER_STATUSES = new Set<OrderStatus>(['PAYMENT_APPROVED', 'SEPARATING']);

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
