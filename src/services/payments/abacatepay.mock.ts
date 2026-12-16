import { redis } from '@/lib/redis';

// Estado em Redis de pagamentos simulados do MOCK_ABACATEPAY para checkCharge responder PAID entre processo e2e e servidor
const PAID_TTL_SECONDS = 24 * 60 * 60;

function paidKey(chargeId: string): string {
  return `mock:abacatepay:paid:${chargeId}`;
}

/** Marks a mock charge paid. Used by the mock's `simulatePayment` and by tests. */
export async function markMockChargePaid(chargeId: string): Promise<void> {
  await redis.set(paidKey(chargeId), '1', 'EX', PAID_TTL_SECONDS);
}

export async function isMockChargePaid(chargeId: string): Promise<boolean> {
  return (await redis.get(paidKey(chargeId))) !== null;
}
