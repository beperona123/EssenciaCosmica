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

// Seleciona o documento mais recente não substituído e não CANCELLED (espelha FiscalService.getActiveDocument)
export function pickActiveFiscalDocument<T extends PendingNfeDocLike>(docs: readonly T[]): T | null {
  const candidates = docs.filter((d) => !d.supersededById && d.status !== 'CANCELLED');
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, d) =>
    new Date(d.createdAt).getTime() > new Date(latest.createdAt).getTime() ? d : latest,
  );
}

// Retorna null quando já existe documento AUTHORIZED ativo; caso contrário classifica para o filtro "NF-e pendente"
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
