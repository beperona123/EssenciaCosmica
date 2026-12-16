import { db } from '@/prisma/db';

export const BATCH_STATUS_ORDER = ['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT'] as const;
export type BatchStatus = typeof BATCH_STATUS_ORDER[number];

// Invariante compartilhada entre rotas admin e cron: no máximo um lote ACTIVE ou PRE_SALE por produto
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

export function resolveAutoSoldOut(status: BatchStatus, availableQuantity: number): BatchStatus {
  return status === 'ACTIVE' && availableQuantity === 0 ? 'SOLD_OUT' : status;
}

// Diferente de resolveAutoSoldOut (admin/cron), uma venda que zera o estoque encerra também lotes PRE_SALE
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

// Seleciona apenas PRE_SALE vencidos; DRAFT nunca avança automaticamente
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

export function planLaunchSweep<T extends SweepableBatch>(batches: readonly T[], now: Date): LaunchSweepPlanItem[] {
  return selectDueForLaunch(batches, now).map((b) => ({
    batchId: b.id,
    toStatus: resolveAutoSoldOut('ACTIVE', b.availableQuantity) as 'ACTIVE' | 'SOLD_OUT',
  }));
}
