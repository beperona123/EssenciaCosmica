/**
 * Tempo máximo em `PENDING`/`PROCESSING` antes de considerar a NF-e travada.
 * Após esse limite, uma consulta sem retorno vira `ERROR` e libera anexo manual.
 * Módulo puro para permitir uso na rota admin e no serviço sem puxar import de banco.
 */
export const NFE_STUCK_AFTER_MINUTES = 30;

export const NFE_FAILED_MESSAGE = 'Não conseguiu ser emitida. Tente emitir manualmente.';

interface StuckCandidate {
  status: string;
  emissionRequestedAt?: string | Date | null;
  createdAt: string | Date;
}

export function isNfeStuck(doc: StuckCandidate, now: number = Date.now()): boolean {
  if (doc.status !== 'PENDING' && doc.status !== 'PROCESSING') return false;
  const anchor = new Date(doc.emissionRequestedAt ?? doc.createdAt).getTime();
  if (Number.isNaN(anchor)) return false;
  return now - anchor >= NFE_STUCK_AFTER_MINUTES * 60_000;
}
