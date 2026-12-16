import { PAID_ORDER_STATUSES, type OrderStatus } from '@/lib/constants/order-status';

/**
 * Regra única de lançamento para despacho (a emissão de NF-e não usa este gate):
 * - `ACTIVE`: lançado (lançamento manual vence `launchDate`).
 * - `SOLD_OUT`: lançado apenas se `launchDate` for nulo ou já tiver passado.
 * - `PRE_SALE`, `DRAFT` ou sem lote: não lançado.
 */
export interface LaunchableBatch {
  status?: string | null;
  launchDate?: Date | string | null;
}

export function isBatchLaunched(batch: LaunchableBatch | null | undefined, now: Date): boolean {
  if (!batch) return false;
  if (batch.status === 'ACTIVE') return true;
  if (batch.status !== 'SOLD_OUT') return false;
  if (batch.launchDate == null) return true;
  return new Date(batch.launchDate).getTime() <= now.getTime();
}

export function findUnlaunchedItem<T extends { batch?: unknown }>(items: T[], now: Date): T | undefined {
  return items.find((item) => !isBatchLaunched(item.batch as LaunchableBatch | null | undefined, now));
}

// Qualquer pedido pago (não cancelado/substituído) pode emitir NF-e mesmo com lote ainda em pré-venda
export function canEmitNfe(orderStatus: string | null | undefined): boolean {
  return typeof orderStatus === 'string' && PAID_ORDER_STATUSES.includes(orderStatus as OrderStatus);
}
