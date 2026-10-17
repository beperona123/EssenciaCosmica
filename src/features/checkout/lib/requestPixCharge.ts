import axios from 'axios';

export interface PixCharge {
  id: string;
  status: string;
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

/**
 * Requests the Pix charge for an order, sharing any in-flight request for the
 * same order so concurrent mounts (e.g. React StrictMode or multiple screens)
 * only trigger a single POST.
 */
export function requestPixCharge(orderId: string): Promise<PixCharge> {
  const existing = inFlightCharges.get(orderId);
  if (existing) {
    return existing;
  }

  const promise = axios
    .post(`/api/orders/${orderId}/pix`)
    .then((res) => res.data.data as PixCharge)
    .finally(() => {
      inFlightCharges.delete(orderId);
    });

  inFlightCharges.set(orderId, promise);
  return promise;
}
