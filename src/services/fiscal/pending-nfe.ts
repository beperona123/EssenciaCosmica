import { isNfeStuck } from './nfe-stuck';

export type PendingNfeState = 'NONE' | 'PROCESSING' | 'ERROR';

export const PENDING_NFE_STATE_LABELS: Record<PendingNfeState, string> = {
  NONE: 'Sem nota',
  PROCESSING: 'Processando',
  ERROR: 'Erro na emissão',
};

export interface PendingNfeDocLike {
  status: string;
  supersededById?: string | null;
  emissionRequestedAt?: string | Date | null;
  createdAt: string | Date;
}

/**
 * Picks the newest non-superseded, non-`CANCELLED` document for an order
 * (matching `FiscalService.getActiveDocument`).
 */
export function pickActiveFiscalDocument<T extends PendingNfeDocLike>(docs: readonly T[]): T | null {
  const candidates = docs.filter((d) => !d.supersededById && d.status !== 'CANCELLED');
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, d) =>
    new Date(d.createdAt).getTime() > new Date(latest.createdAt).getTime() ? d : latest,
  );
}

/**
 * Classifies an order's active fiscal document for the "NF-e pendente" filter:
 * returns `'NONE'` / `'PROCESSING'` / `'ERROR'` when the order still lacks an
 * `AUTHORIZED` document, or `null` once an `AUTHORIZED` document is active.
 */
export function classifyPendingNfeState(
  docs: readonly PendingNfeDocLike[],
  now: number = Date.now(),
): PendingNfeState | null {
  const active = pickActiveFiscalDocument(docs);
  if (!active) return 'NONE';
  if (active.status === 'AUTHORIZED') return null;
  if (active.status === 'PENDING' || active.status === 'PROCESSING') {
    return isNfeStuck(active, now) ? 'ERROR' : 'PROCESSING';
  }
  return 'ERROR';
}
