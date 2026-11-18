import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, InfrastructureError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { hasConflictingSellableBatch, planLaunchSweep, selectDueForLaunch } from '@/services/batches/batch-status.service';
import { logError } from '@/lib/log';

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get('authorization');
  if (header?.startsWith('Bearer ')) {
    return timingSafeEqualStrings(header.slice('Bearer '.length), secret);
  }
  const query = req.nextUrl.searchParams.get('secret');
  if (query) return timingSafeEqualStrings(query, secret);
  return false;
}

/**
 * Scheduled sweep that flips a `PRE_SALE` batch to `ACTIVE` (or `SOLD_OUT`,
 * per the existing auto-sold-out-on-zero-stock rule) once its `launchDate`
 * has passed — mirrors `GET /api/cron/nfe-reconcile`'s shared-secret guard
 * pattern. `DRAFT → PRE_SALE` is never touched here — going on pre-sale
 * stays a manual admin "publish" action (see design D3).
 *
 * Contract: `specs/admin-batches/spec.md` "Launch date automatically advances a batch to active".
 */
export const GET = apiHandler(async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new InfrastructureError('CRON_SECRET não configurado.');
  if (!isAuthorized(req, secret)) throw new AuthenticationError('Credencial de cron ausente ou inválida.');

  const preSaleBatches = await db.orm.public.Batch.where({ status: 'PRE_SALE' }).all();
  const due = selectDueForLaunch(preSaleBatches, new Date());
  const plan = planLaunchSweep(due, new Date());
  const byId = new Map(due.map((b) => [b.id, b]));

  let advanced = 0;
  let skipped = 0;
  const advancedProductIds: string[] = [];
  for (const item of plan) {
    const batch = byId.get(item.batchId)!;
    // A conflict here means a data inconsistency that predates this sweep
    // (two PRE_SALE/ACTIVE rows for one product) — log and skip rather than
    // fail the whole sweep over one bad row (design D3).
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
