import { ExternalServiceError, InfrastructureError } from '@/lib/errors';

const API_BASE = 'https://api.abacatepay.com/v2';

export interface PixCharge {
  readonly id: string;
  readonly status: string;
  readonly brCode: string;
  readonly brCodeBase64: string;
  readonly expiresAt: string;
  readonly devMode: boolean;
}

export interface ChargeStatus {
  readonly id: string;
  readonly status: string;
  readonly expiresAt: string;
}

function apiKey(): string {
  const key = process.env.ABACATEPAY_API_KEY;
  if (!key) {
    throw new InfrastructureError('AbacatePay não configurado (ABACATEPAY_API_KEY ausente).');
  }
  return key;
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const key = apiKey(); // throws InfrastructureError — must not be caught below as a network failure

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
  } catch {
    throw new ExternalServiceError('Falha ao contatar a AbacatePay.');
  }

  let json: { data?: T; error?: string | null; success?: boolean } | null = null;
  try {
    json = await res.json();
  } catch {
    // fall through — handled by the !res.ok / !json.data checks below
  }

  if (!res.ok || !json?.success || !json.data) {
    throw new ExternalServiceError(json?.error ?? 'Falha ao processar pagamento com a AbacatePay.');
  }

  return json.data;
}

/**
 * Thin client for AbacatePay's "transparent checkout" PIX product — creating
 * a charge, checking its status, and (dev-mode keys only) simulating a
 * successful payment. See https://docs.abacatepay.com.
 *
 * Real Pix reconciliation (retries, disputes, refunds) is out of scope here —
 * `real-pix-integration` covers the rest of the provider surface. This gives
 * `customer-order-lifecycle` a real charge + a real webhook to confirm it.
 */
export class AbacatePayService {
  /** Creates a PIX charge for `amount` (in cents), tagged with our `externalId` (the Order id). */
  static async createPixCharge(input: {
    amount: number;
    externalId: string;
    description?: string;
  }): Promise<PixCharge> {
    return request<PixCharge>('/transparents/create', {
      method: 'POST',
      body: JSON.stringify({
        method: 'PIX',
        data: {
          amount: input.amount,
          externalId: input.externalId,
          description: input.description,
        },
      }),
    });
  }

  /** Reads a charge's current status. */
  static async checkCharge(chargeId: string): Promise<ChargeStatus> {
    return request<ChargeStatus>(`/transparents/check?id=${encodeURIComponent(chargeId)}`, {
      method: 'GET',
    });
  }

  /** Dev-mode only: marks a charge as paid without a real PIX transfer. */
  static async simulatePayment(chargeId: string): Promise<ChargeStatus> {
    return request<ChargeStatus>(`/transparents/simulate-payment?id=${encodeURIComponent(chargeId)}`, {
      method: 'POST',
    });
  }
}
