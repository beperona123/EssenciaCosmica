import { z } from 'zod';

/**
 * Canonical `Order.status` values.
 *
 * `Order.status` is a free-form string in the Prisma contract (see
 * `openspec/changes/add-admin-orders/design.md`), so this constant is the single
 * source of truth every write site MUST use to avoid casing / spelling drift.
 * When `customer-order-lifecycle` starts creating orders it reuses this module
 * rather than redefining the values.
 */
export const ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'PAYMENT_APPROVED',
  'PRODUCING',
  'SHIPPED',
  'DELIVERED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Zod enum over every valid order status. */
export const orderStatusSchema = z.enum(ORDER_STATUSES);

/** The status a brand-new order starts in, before the payment gateway acts. */
export const INITIAL_ORDER_STATUS: OrderStatus = 'AWAITING_PAYMENT';

/**
 * Statuses an admin operator may set from the order detail UI. Entering or
 * leaving `AWAITING_PAYMENT` / `PAYMENT_APPROVED` is the payment gateway's job,
 * so those two are never offered to a human.
 */
export const ADMIN_SETTABLE_ORDER_STATUSES = [
  'PRODUCING',
  'SHIPPED',
  'DELIVERED',
] as const satisfies readonly OrderStatus[];

export type AdminSettableOrderStatus = (typeof ADMIN_SETTABLE_ORDER_STATUSES)[number];

/** Zod enum over the admin-settable subset. */
export const adminSettableOrderStatusSchema = z.enum(ADMIN_SETTABLE_ORDER_STATUSES);

/** pt-BR display labels for each status. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'Aguardando Pagamento',
  PAYMENT_APPROVED: 'Pagamento Aprovado',
  PRODUCING: 'Confeccionando',
  SHIPPED: 'Enviado',
  DELIVERED: 'Entregue',
};
