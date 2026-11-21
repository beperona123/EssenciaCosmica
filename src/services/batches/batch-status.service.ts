import { db } from '@/prisma/db';

export const BATCH_STATUS_ORDER = ['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT'] as const;
export type BatchStatus = typeof BATCH_STATUS_ORDER[number];

/**
 * `true` when another batch of the same product already holds `ACTIVE` or
 * `PRE_SALE` — the D2 invariant checked by both the admin batch create/update
 * routes and the launch-sweep cron before writing a status into either state.
 *
 * Contract: `specs/admin-batches/spec.md` "At most one active-or-pre-sale batch per product".
 */
export async function hasConflictingSellableBatch(productId: string, excludeBatchId?: string): Promise<boolean> {
  let query = db.orm.public.Batch
    .where({ productId })
    .where((b) => b.status.in(['ACTIVE', 'PRE_SALE']));
  if (excludeBatchId) {
    query = query.where((b) => b.id.neq(excludeBatchId));
  }
  const conflicting = await query.first();
  return conflicting != null;
}

/**
 * A batch whose status is `ACTIVE` with zero `availableQuantity` auto-
 * transitions to `SOLD_OUT` — the existing rule from the `PATCH` route,
 * reused as-is by the launch-sweep cron (D3).
 */
export function resolveAutoSoldOut(status: BatchStatus, availableQuantity: number): BatchStatus {
  return status === 'ACTIVE' && availableQuantity === 0 ? 'SOLD_OUT' : status;
}

/**
 * fix-order-zero-stock-marks-sold-out: the status a batch takes when a sale
 * leaves `remaining` units. Unlike `resolveAutoSoldOut` (admin PATCH and launch
 * sweep, where a `PRE_SALE` batch with no stock "has not shipped yet"), a sale
 * that takes the last unit closes both `ACTIVE` and `PRE_SALE` batches.
 */
export function resolveStatusAfterSale(status: string, remaining: number): { status: string; soldOut: boolean } {
  const soldOut = remaining <= 0 && (status === 'ACTIVE' || status === 'PRE_SALE');
  return { status: soldOut ? 'SOLD_OUT' : status, soldOut };
}

interface SweepableBatch {
  id: string;
  status: string;
  launchDate: string | Date | null;
  availableQuantity: number;
}

/** Pure selection: `PRE_SALE` batches whose `launchDate` has passed. `DRAFT` is never selected — going on pre-sale stays a manual publish action. */
export function selectDueForLaunch<T extends SweepableBatch>(batches: readonly T[], now: Date): T[] {
  return batches.filter((b) => {
    if (b.status !== 'PRE_SALE' || b.launchDate == null) return false;
    return new Date(b.launchDate).getTime() <= now.getTime();
  });
}

export interface LaunchSweepPlanItem {
  batchId: string;
  toStatus: 'ACTIVE' | 'SOLD_OUT';
}

/**
 * Pure plan for the launch-sweep cron: which due `PRE_SALE` batches advance,
 * and to what status (subject to the auto-`SOLD_OUT`-on-zero-stock rule).
 * DB-free — the cron route resolves conflicts (D2) and writes separately.
 */
export function planLaunchSweep<T extends SweepableBatch>(batches: readonly T[], now: Date): LaunchSweepPlanItem[] {
  return selectDueForLaunch(batches, now).map((b) => ({
    batchId: b.id,
    toStatus: resolveAutoSoldOut('ACTIVE', b.availableQuantity) as 'ACTIVE' | 'SOLD_OUT',
  }));
}
