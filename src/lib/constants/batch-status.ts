// Marcar lote como esgotado muda o status para SOLD_OUT sem zerar o estoque, então o status define vendabilidade
export const SELLABLE_BATCH_STATUSES: readonly string[] = ['ACTIVE', 'PRE_SALE'];
