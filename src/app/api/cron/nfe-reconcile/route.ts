import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, InfrastructureError } from '@/lib/errors';
import { logError } from '@/lib/log';
import { db } from '@/prisma/db';
import { FiscalService } from '@/services/fiscal/fiscal.service';

const STALE_MINUTES = 2;
const RECONCILE_CONCURRENCY = 5;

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
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new InfrastructureError('CRON_SECRET não configurado.');
  if (!isAuthorized(req, secret)) throw new AuthenticationError('Credencial de cron ausente ou inválida.');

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
