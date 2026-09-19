import crypto from 'crypto';
import { z } from 'zod';
import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';

const API_BASE = 'https://api.abacatepay.com/v2';

/**
 * AbacatePay's real API rejects certain punctuation in `description` —
 * confirmed: em dash "—" (U+2014) → 502 "Disallowed character in
 * description". Undocumented (see docs.abacatepay.com); `MOCK_ABACATEPAY`
 * never validates it, so a bad character only surfaces against the real
 * sandbox (see `local-sandbox-env-setup`). `description` is built from
 * admin-entered `Product.name`/`category` (`OrderService.buildPixDescription`),
 * not a fixed literal, so it must be validated at this boundary rather than
 * trusted. Allowlists Unicode letters/digits (covers accented Portuguese —
 * confirmed accepted, e.g. AbacatePay's own docs use "Cobrança") plus a small
 * set of safe punctuation, rather than denylisting only the one character
 * seen so far.
 */
const pixDescriptionSchema = z
  .string()
  .max(160, 'Descrição do PIX excede o tamanho máximo permitido.')
  .regex(/^[\p{L}\p{N}\s,.\-()]*$/u, 'Descrição do PIX contém caractere não suportado pela AbacatePay.');

/**
 * When set, every method below returns canned data instead of calling the
 * real AbacatePay API — no network, no real credentials. Mirrors `MOCK_OTP`'s
 * shape (presence-gated, no separate `NODE_ENV` check; it is simply never set
 * outside `.env.test` / e2e). Exists so Playwright e2e can drive a real
 * `POST /api/orders/[id]/pix` round trip through our own routes while the
 * *external* leg stays deterministic — see `pix-payment-expiry` design.md.
 */
function isMocked(): boolean {
  return !!process.env.MOCK_ABACATEPAY;
}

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
  /**
   * Creates a PIX charge for `amount` (in cents), tagged with our
   * `externalId` (the Order id). `expiresIn` (seconds) overrides AbacatePay's
   * own default TTL when given — see `data.expiresIn` in their `/transparents/
   * create` reference.
   */
  static async createPixCharge(input: {
    amount: number;
    externalId: string;
    description?: string;
    expiresIn?: number;
  }): Promise<PixCharge> {
    if (input.description !== undefined) {
      const parsed = pixDescriptionSchema.safeParse(input.description);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Descrição do PIX inválida.', {
          description: input.description,
        });
      }
    }
    if (isMocked()) {
      const expiresInSeconds = input.expiresIn ?? 3600;
      return {
        id: `mock_${crypto.randomUUID()}`,
        status: 'PENDING',
        brCode: '00020126-mock-br-code',
        brCodeBase64: 'data:image/png;base64,mock',
        expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
        devMode: true,
      };
    }
    return request<PixCharge>('/transparents/create', {
      method: 'POST',
      body: JSON.stringify({
        method: 'PIX',
        data: {
          amount: input.amount,
          externalId: input.externalId,
          description: input.description,
          expiresIn: input.expiresIn,
        },
      }),
    });
  }

  /**
   * Reads a charge's current status. Mocked mode always reports `PENDING`
   * (never paid) — sufficient to exercise the expiry/auto-cancel path
   * deterministically; the "paid" path is covered separately by
   * `simulatePayment`.
   */
  static async checkCharge(chargeId: string): Promise<ChargeStatus> {
    if (isMocked()) {
      return { id: chargeId, status: 'PENDING', expiresAt: new Date().toISOString() };
    }
    return request<ChargeStatus>(`/transparents/check?id=${encodeURIComponent(chargeId)}`, {
      method: 'GET',
    });
  }

  /** Dev-mode only: marks a charge as paid without a real PIX transfer. */
  static async simulatePayment(chargeId: string): Promise<ChargeStatus> {
    if (isMocked()) {
      return { id: chargeId, status: 'PAID', expiresAt: new Date().toISOString() };
    }
    return request<ChargeStatus>(`/transparents/simulate-payment?id=${encodeURIComponent(chargeId)}`, {
      method: 'POST',
    });
  }
}
