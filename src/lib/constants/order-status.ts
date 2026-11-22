import { z } from 'zod';

// Display order of the buyer's timeline: separation happens after payment (B-09).
export const ORDER_LIFECYCLE_STATUSES = [
  'AWAITING_PAYMENT',
  'PAYMENT_APPROVED',
  'SEPARATING',
  'SHIPPED',
  'DELIVERED',
] as const;

export const ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'SEPARATING',
  'PAYMENT_APPROVED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'REPLACED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAID_ORDER_STATUSES: readonly OrderStatus[] = [
  'PAYMENT_APPROVED',
  'SEPARATING',
  'SHIPPED',
  'DELIVERED',
];

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'DELIVERED',
  'CANCELLED',
  'REPLACED',
];

export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const INITIAL_ORDER_STATUS: OrderStatus = 'AWAITING_PAYMENT';

export const ADMIN_SETTABLE_ORDER_STATUSES = [
  'SEPARATING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const satisfies readonly OrderStatus[];

export type AdminSettableOrderStatus = (typeof ADMIN_SETTABLE_ORDER_STATUSES)[number];

export const adminSettableOrderStatusSchema = z.enum(ADMIN_SETTABLE_ORDER_STATUSES);

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'Aguardando Pagamento',
  PAYMENT_APPROVED: 'Pagamento Aprovado',
  SEPARATING: 'Separando Pedido',
  SHIPPED: 'Enviado',
  DELIVERED: 'Entregue',
  CANCELLED: 'Cancelado',
  REPLACED: 'Substituído',
};

/** Standard reason recorded when an unpaid order is auto-cancelled by `PaymentExpiryService`. */
export const PIX_EXPIRY_CANCELLATION_REASON = 'O pagamento do pedido não foi confirmado';

/** Reason recorded when the buyer cancels their own order awaiting payment. */
export const CUSTOMER_CANCELLATION_REASON = 'Cancelado pelo cliente';

export const ORDER_STATUS_SEVERITY: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'warning',
  PAYMENT_APPROVED: 'success',
  SEPARATING: 'info',
  SHIPPED: 'info',
  DELIVERED: 'success',
  CANCELLED: 'cancelled',
  REPLACED: 'cancelled',
};
