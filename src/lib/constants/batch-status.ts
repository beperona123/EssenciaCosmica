/**
 * Only `PRE_SALE` and `ACTIVE` batches sell (fix-sold-out-batch-still-sells):
 * "Marcar como Esgotado" moves a batch to `SOLD_OUT` without zeroing its stock,
 * so stock alone cannot tell.
 */
export const SELLABLE_BATCH_STATUSES: readonly string[] = ['ACTIVE', 'PRE_SALE'];
