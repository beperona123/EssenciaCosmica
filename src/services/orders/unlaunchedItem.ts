/**
 * The pre-sale rule shared by dispatch and NF-e emission: an order is ready
 * only when every item's batch is `ACTIVE`. Returns the first item that
 * isn't, or `undefined` when all are.
 */
export function findUnlaunchedItem<T extends { batch?: unknown }>(items: T[]): T | undefined {
  return items.find((item) => (item.batch as Record<string, unknown> | null | undefined)?.status !== 'ACTIVE');
}
