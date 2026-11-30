import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { logError } from '@/lib/log';
import { db } from '@/prisma/db';
import { FiscalService } from '@/services/fiscal/fiscal.service';

const STALE_MINUTES = 2;
const RECONCILE_CONCURRENCY = 5;
const BUYER_EMAIL_RETRY_WINDOW_HOURS = 24;
/** Missing NF-e files are fetched for longer than the e-mail retry, so a late DANFE still reaches the buyer. */
const MISSING_FILES_RETRY_WINDOW_DAYS = 7;
const MAX_BUYER_EMAIL_RETRIES = 5;

interface SweepCounts {
  reconciled: number;
  failed: number;
  pending: number;
}

interface EmailRetryCounts {
  checked: number;
  sent: number;
  failed: number;
}

/** Runs `fn` over `items` with at most `concurrency` in flight. */
async function runBounded<T>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let next = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await fn(items[i]!);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
}

/**
 * Bounded-concurrency `reconcile` over a batch of `ref`s — mirrors
 * `PaymentExpiryService.reconcileMany`, but each document is isolated: one
 * provider or database error counts as `failed` and never stops the others.
 * `noop` (another reconcile or a manual attach settled it first) is not counted.
 */
async function reconcileAll(refs: readonly string[]): Promise<SweepCounts> {
  const counts: SweepCounts = { reconciled: 0, failed: 0, pending: 0 };

  await runBounded(refs, RECONCILE_CONCURRENCY, async (ref) => {
    try {
      const outcome = await FiscalService.reconcile(ref);
      if (outcome === 'authorized' || outcome === 'rejected') counts.reconciled++;
      else if (outcome === 'error') counts.failed++;
      else if (outcome === 'pending') counts.pending++;
    } catch (err) {
      counts.failed++;
      logError('cron/nfe-reconcile', `reconcile failed for ${ref}`, err);
    }
  });

  return counts;
}

/**
 * Retries missed buyer invoice e-mails for recently `AUTHORIZED` active
 * documents (`fix-nfe-buyer-email-retry`), delegating claim/single-send to
 * `FiscalService.notifyBuyerIfAuthorized`.
 */
async function retryBuyerEmails(
  docs: readonly { id: string; orderId: string }[],
): Promise<EmailRetryCounts> {
  const counts: EmailRetryCounts = { checked: docs.length, sent: 0, failed: 0 };

  await runBounded(docs, RECONCILE_CONCURRENCY, async (doc) => {
    try {
      const sent = await FiscalService.notifyBuyerIfAuthorized(doc.id, doc.orderId);
      if (sent) counts.sent++;
    } catch (err) {
      counts.failed++;
      logError('cron/nfe-reconcile', `buyer email retry failed for ${doc.id}`, err);
    }
  });

  return counts;
}

/**
 * Scheduled sweep for `FiscalDocument`s stuck `PENDING`/`PROCESSING` — the
 * *primary* resolution path, since Dados Jah offers no callback (see design
 * D5 / Risks) — plus bounded retry of missed buyer e-mails on `AUTHORIZED`
 * documents (`fix-nfe-buyer-email-retry`). Run every few minutes, not hourly.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  requireCronAuth(req);

  const nowMs = Date.now();
  const staleBeforeMs = nowMs - STALE_MINUTES * 60_000;
  const emailRetryAfterMs = nowMs - BUYER_EMAIL_RETRY_WINDOW_HOURS * 60 * 60_000;
  const filesRetryAfterMs = nowMs - MISSING_FILES_RETRY_WINDOW_DAYS * 24 * 60 * 60_000;

  const [pending, processing, authorized] = await Promise.all([
    db.orm.public.FiscalDocument.where({ status: 'PENDING' }).all(),
    db.orm.public.FiscalDocument.where({ status: 'PROCESSING' }).all(),
    db.orm.public.FiscalDocument.where({ status: 'AUTHORIZED' }).all(),
  ]);

  const stale = [...pending, ...processing].filter((doc) => {
    const anchor = doc.emissionRequestedAt ?? doc.createdAt;
    return new Date(anchor).getTime() <= staleBeforeMs;
  });

  const unnotified = authorized.filter((doc) => {
    if (doc.buyerNotifiedAt != null || doc.supersededById != null) return false;
    if ((doc.retryCount ?? 0) >= MAX_BUYER_EMAIL_RETRIES) return false;
    // Manual uploads carry SEFAZ's original `<dhRecbto>` as `authorizedAt`, which
    // may be older than 24h even when attached moments ago; anchor their window
    // on `createdAt` (when the document entered the system).
    const anchor = doc.source === 'MANUAL' ? doc.createdAt : (doc.authorizedAt ?? doc.createdAt);
    return new Date(anchor).getTime() >= emailRetryAfterMs;
  });

  // Provider NF-e authorized recently but missing a stored file (fix-nfe-danfe-before-buyer-email): fetched
  // again here, before the e-mail retry, whose claim needs both keys. No repeated AdminTask. Its window is longer
  // than the e-mail one: a document past that window is e-mailed right after its files are complete.
  const missingFiles = authorized.filter((doc) => {
    if (doc.supersededById != null || doc.source === 'MANUAL') return false;
    if (doc.xmlS3Key && doc.danfeS3Key) return false;
    return new Date(doc.authorizedAt ?? doc.createdAt).getTime() >= filesRetryAfterMs;
  });
  const inEmailRetry = new Set(unnotified.map((doc) => doc.id));

  const counts = await reconcileAll(stale.map((doc) => doc.ref));
  let filesStored = 0;
  await runBounded(missingFiles, RECONCILE_CONCURRENCY, async (doc) => {
    try {
      if (!(await FiscalService.storeFiles(doc.ref, doc, undefined, { raiseTask: false }))) return;
      filesStored++;
      // The e-mail retry below covers the recent ones; the atomic claim sends one e-mail at most.
      if (doc.buyerNotifiedAt == null && !inEmailRetry.has(doc.id)) {
        await FiscalService.notifyBuyerIfAuthorized(doc.id, doc.orderId);
      }
    } catch (err) {
      logError('cron/nfe-reconcile', `storing files failed for ${doc.id}`, err);
    }
  });
  const emailCounts = await retryBuyerEmails(unnotified);

  return NextResponse.json(
    {
      data: {
        checked: stale.length,
        ...counts,
        ...(missingFiles.length > 0 ? { filesStored } : {}),
        ...(emailCounts.checked > 0 ? { emailRetried: emailCounts.sent, emailFailed: emailCounts.failed } : {}),
      },
    },
    { status: 200 },
  );
});
