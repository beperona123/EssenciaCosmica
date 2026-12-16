import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { db } from '@/prisma/db';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { hasConflictingSellableBatch, planLaunchSweep, selectDueForLaunch } from '@/services/batches/batch-status.service';
import { logError } from '@/lib/log';

// Promove lotes PRE_SALE para ACTIVE (ou SOLD_OUT se sem estoque) após launchDate; DRAFT -> PRE_SALE permanece manual
export const GET = apiHandler(async (req: NextRequest) => {
  requireCronAuth(req);

  const preSaleBatches = await db.orm.public.Batch.where({ status: 'PRE_SALE' }).all();
  const due = selectDueForLaunch(preSaleBatches, new Date());
  const plan = planLaunchSweep(due, new Date());
  const byId = new Map(due.map((b) => [b.id, b]));

  let advanced = 0;
  let skipped = 0;
  const advancedProductIds: string[] = [];
  for (const item of plan) {
    const batch = byId.get(item.batchId)!;
    // Pula lote com inconsistência pré-existente (dois lotes vendáveis) para não abortar toda a varredura
    if (await hasConflictingSellableBatch(batch.productId, batch.id)) {
      logError(
        'batch-launch-sweep',
        `skipping batch ${batch.id} — product ${batch.productId} already has a conflicting ACTIVE/PRE_SALE batch`,
      );
      skipped++;
      continue;
    }
    // Guarded write (design D3): only while the row is still `PRE_SALE` and still has the stock the
    // plan was made on. Two sweeps at once, an admin edit, or a sale emptying the batch meanwhile
    // leave zero rows written; the next run re-plans from the fresh row. A unique-index error on
    // one row is logged and skipped instead of failing the whole sweep.
    try {
      const guarded = db.orm.public.Batch.where({ id: item.batchId, status: 'PRE_SALE' });
      const written = await (item.toStatus === 'ACTIVE'
        ? guarded.where((b) => b.availableQuantity.gt(0))
        : guarded.where({ availableQuantity: 0 })
      ).updateAll({ status: item.toStatus });
      if (written.length === 0) {
        skipped++;
        continue;
      }
    } catch (error) {
      logError('batch-launch-sweep', `skipping batch ${batch.id} — write failed`, error);
      skipped++;
      continue;
    }
    advancedProductIds.push(batch.productId);
    advanced++;
  }

  if (advancedProductIds.length > 0) {
    await invalidateCatalog(advancedProductIds);
  }

  return NextResponse.json({ data: { checked: due.length, advanced, skipped } }, { status: 200 });
});
