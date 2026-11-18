/**
 * The launch rule shared by dispatch, the ready-to-dispatch filter, the NF-e
 * request on separation, the order-confirmed email and "Despachei por fora"
 * (design D1/D2 of `fix-sold-out-batch-blocks-dispatch`).
 *
 * - `ACTIVE`: launched (an admin launching early by hand wins over `launchDate`).
 * - `SOLD_OUT`: launched only when `launchDate` is null or has passed. A pre-sale
 *   that sold out before its date stays held until the date; a batch that sold
 *   out after launching is dispatchable.
 * - `PRE_SALE`, `DRAFT`, no batch: not launched.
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

/** Returns the first item whose batch is not launched, or `undefined` when all are. */
export function findUnlaunchedItem<T extends { batch?: unknown }>(items: T[], now: Date): T | undefined {
  return items.find((item) => !isBatchLaunched(item.batch as LaunchableBatch | null | undefined, now));
}
