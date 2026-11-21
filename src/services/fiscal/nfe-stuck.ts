/**
 * How long an NF-e may stay `PENDING`/`PROCESSING` before it counts as stuck
 * (`fix-nfe-emission-failure-recovery`). Past this, a consult that returns no
 * NF-e becomes `ERROR`, and the admin may attach an NF-e issued outside the
 * system. Pure on purpose: the admin route and the service both use it, and
 * neither may pull a database import into the other.
 */
export const NFE_STUCK_AFTER_MINUTES = 30;

/** The copy shown to the admin for a failed or stuck emission (owner decision 2026-11-09). */
export const NFE_FAILED_MESSAGE = 'Não conseguiu ser emitida. Tente emitir manualmente.';

interface StuckCandidate {
  status: string;
  emissionRequestedAt?: string | Date | null;
  createdAt: string | Date;
}

/** True for an open (`PENDING`/`PROCESSING`) document older than the threshold. */
export function isNfeStuck(doc: StuckCandidate, now: number = Date.now()): boolean {
  if (doc.status !== 'PENDING' && doc.status !== 'PROCESSING') return false;
  const anchor = new Date(doc.emissionRequestedAt ?? doc.createdAt).getTime();
  if (Number.isNaN(anchor)) return false;
  return now - anchor >= NFE_STUCK_AFTER_MINUTES * 60_000;
}
