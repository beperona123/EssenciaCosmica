import { redis } from '@/lib/redis';

/**
 * `MOCK_ABACATEPAY`'s memory of simulated payments (`abacatepay-webhook-signature-
 * verification` D6). The webhook confirms each payment with `checkCharge` before
 * approving (D5), so the mock must answer `PAID` for a charge "Simular pagamento"
 * paid and `PENDING` for every other one, like the real sandbox. Kept in Redis so
 * the e2e test process and the app server share it.
 */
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
