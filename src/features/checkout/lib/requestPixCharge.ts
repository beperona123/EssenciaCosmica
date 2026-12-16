import axios from 'axios';
import '@/lib/httpClient';
import { generateIdempotencyKey } from './idempotencyKey';

export interface PixCharge {
  brCode: string;
  brCodeBase64: string;
  devMode: boolean;
  expiresAt: string;
  amount?: number;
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

// Deduplica requisições em voo por orderId (ex.: StrictMode ou múltiplas telas) e reutiliza a mesma Idempotency-Key em retentativas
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
