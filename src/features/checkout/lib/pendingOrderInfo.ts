import { apiErrorCode } from '@/lib/httpError';

/** The order awaiting payment the checkout modal talks about. */
export interface PendingOrderInfo {
  id: string;
  total: number;
  /** ISO deadline of the Pix charge, when known. */
  payBy: string | null;
}

/** Short, recognisable reference for an order id (the order page's heading shows the full id). */
export function orderReference(orderId: string): string {
  return `#${orderId.slice(0, 8).toUpperCase()}`;
}

/**
 * "22/11 às 17:30", or `null` without a usable deadline. A deadline already behind us is dropped too:
 * the order keeps awaiting payment until the sweeper runs, but we should not promise a time that has passed.
 */
export function payByLabel(payBy: string | null): string | null {
  if (!payBy) return null;
  const date = new Date(payBy);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return null;
  const day = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${day} às ${time}`;
}

/** The modal's view of `GET /api/orders/:id` (raw API body), when that order still awaits payment. */
export function pendingOrderFromApiOrder(order: { id: string; status: string; total: number | string; paymentExpiresAt?: string | null }): PendingOrderInfo | null {
  if (order.status !== 'AWAITING_PAYMENT') return null;
  return { id: order.id, total: Number(order.total) || 0, payBy: order.paymentExpiresAt ?? null };
}

/** The pending order a `409 PENDING_ORDER_EXISTS` refusal names in `details`, or `null` for any other error. */
export function pendingOrderFromConflict(err: unknown): PendingOrderInfo | null {
  if (apiErrorCode(err) !== 'PENDING_ORDER_EXISTS') return null;
  const details = (err as { response?: { data?: { details?: { orderId?: unknown; total?: unknown; payBy?: unknown } } } }).response?.data?.details;
  if (typeof details?.orderId !== 'string') return null;
  return {
    id: details.orderId,
    total: Number(details.total) || 0,
    payBy: typeof details.payBy === 'string' ? details.payBy : null,
  };
}
