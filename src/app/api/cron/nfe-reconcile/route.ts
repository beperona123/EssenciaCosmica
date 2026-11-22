import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { logError } from '@/lib/log';
import { db } from '@/prisma/db';
import { FiscalService } from '@/services/fiscal/fiscal.service';

const STALE_MINUTES = 2;
const RECONCILE_CONCURRENCY = 5;

interface SweepCounts {
  reconciled: number;
  failed: number;
  pending: number;
}

/**
 * Bounded-concurrency `reconcile` over a batch of `ref`s — mirrors
 * `PaymentExpiryService.reconcileMany`, but each document is isolated: one
 * provider or database error counts as `failed` and never stops the others.
 * `noop` (another reconcile or a manual attach settled it first) is not counted.
 */
async function reconcileAll(refs: readonly string[]): Promise<SweepCounts> {
  const counts: SweepCounts = { reconciled: 0, failed: 0, pending: 0 };
  let next = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= refs.length) return;
      try {
        const outcome = await FiscalService.reconcile(refs[i]!);
        if (outcome === 'authorized' || outcome === 'rejected') counts.reconciled++;
        else if (outcome === 'error') counts.failed++;
        else if (outcome === 'pending') counts.pending++;
      } catch (err) {
        counts.failed++;
        logError('cron/nfe-reconcile', `reconcile failed for ${refs[i]}`, err);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(RECONCILE_CONCURRENCY, refs.length) }, () => worker()));
  return counts;
}

/**
 * Scheduled sweep for `FiscalDocument`s stuck `PENDING`/`PROCESSING` — the
 * *primary* resolution path, since Dados Jah offers no callback (see design
 * D5 / Risks). Run every few minutes, not hourly.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  requireCronAuth(req);

  const staleBeforeMs = Date.now() - STALE_MINUTES * 60_000;
  const [pending, processing] = await Promise.all([
    db.orm.public.FiscalDocument.where({ status: 'PENDING' }).all(),
    db.orm.public.FiscalDocument.where({ status: 'PROCESSING' }).all(),
  ]);

  const stale = [...pending, ...processing].filter((doc) => {
    const anchor = doc.emissionRequestedAt ?? doc.createdAt;
    return new Date(anchor).getTime() <= staleBeforeMs;
  });

  const counts = await reconcileAll(stale.map((doc) => doc.ref));

  return NextResponse.json({ data: { checked: stale.length, ...counts } }, { status: 200 });
});
