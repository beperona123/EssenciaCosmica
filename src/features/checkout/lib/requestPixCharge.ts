import axios from 'axios';
import '@/lib/httpClient';
import { generateIdempotencyKey } from './idempotencyKey';

export interface PixCharge {
  brCode: string;
  brCodeBase64: string;
  devMode: boolean;
  expiresAt: string;
  /** Order total in BRL. */
  amount?: number;
  /** Lifetime the charge was issued with; the bar's full width. */
  expiresInSeconds?: number;
}

const inFlightCharges = new Map<string, Promise<PixCharge>>();
const pixIdempotencyKeys = new Map<string, string>();

function getPixIdempotencyKey(orderId: string): string {
  const existing = pixIdempotencyKeys.get(orderId);
  if (existing) return existing;
  const key = generateIdempotencyKey();
  pixIdempotencyKeys.set(orderId, key);
  return key;
}

/**
 * Requests the Pix charge for an order, sharing any in-flight request for the
 * same order so concurrent mounts (e.g. React StrictMode or multiple screens)
 * only trigger a single POST, and reusing one `Idempotency-Key` per order
 * across retries.
 */
export function requestPixCharge(orderId: string): Promise<PixCharge> {
  const existing = inFlightCharges.get(orderId);
  if (existing) {
    return existing;
  }

  const idempotencyKey = getPixIdempotencyKey(orderId);
  const promise = axios
    .post(`/api/orders/${orderId}/pix`, undefined, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
    .then((res) => res.data.data as PixCharge)
    .finally(() => {
      inFlightCharges.delete(orderId);
    });

  inFlightCharges.set(orderId, promise);
  return promise;
}
