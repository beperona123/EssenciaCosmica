import crypto from 'crypto';
import { z } from 'zod';
import { InfrastructureError, providerFailure, ValidationError } from '@/lib/errors';
import { isSandboxTier, isMockEnabled } from '@/lib/env';
import { parseProviderResponse } from '@/lib/providerContract';
import { chargeStatusSchema, pixChargeSchema, type ChargeStatus, type PixCharge } from './abacatepay.schema';
import { isMockChargePaid, markMockChargePaid } from './abacatepay.mock';

export type { ChargeStatus, PixCharge } from './abacatepay.schema';

const API_BASE = 'https://api.abacatepay.com/v2';

/**
 * A API real da AbacatePay rejeita certas pontuações em `description` (ex.: travessão `—` retorna 502).
 * Como `description` vem do nome/categoria do produto, aplica allowlist de letras/dígitos Unicode e pontuação segura.
 */
const pixDescriptionSchema = z
  .string()
  .max(160, 'Descrição do PIX excede o tamanho máximo permitido.')
  .regex(/^[\p{L}\p{N}\s,.\-()]*$/u, 'Descrição do PIX contém caractere não suportado pela AbacatePay.');

// Ativado por variável de ambiente para e2e determinístico sem chamadas reais à AbacatePay
function isMocked(): boolean {
  return isMockEnabled('MOCK_ABACATEPAY');
}

function apiKey(): string {
  const key = process.env.ABACATEPAY_API_KEY;
  if (!key) {
    throw new InfrastructureError('AbacatePay não configurado (ABACATEPAY_API_KEY ausente).');
  }
  return key;
}

// Limite de tempo porque a criação da cobrança roda sob lock de linha no pedido (PixChargeService)
const REQUEST_TIMEOUT_MS = 10_000;

async function readAbacateResponse(res: Response): Promise<{
  rawText: string;
  json: { data?: unknown; error?: string | null; success?: boolean } | null;
}> {
  if (typeof res.text === 'function') {
    try {
      const rawText = await res.text();
      try {
        return { rawText, json: JSON.parse(rawText) as { data?: unknown; error?: string | null; success?: boolean } };
      } catch {
        return { rawText, json: null };
      }
    } catch {
      }
  }
  if (typeof res.json === 'function') {
    try {
      const json = (await res.json()) as { data?: unknown; error?: string | null; success?: boolean } | null;
      return { rawText: json ? JSON.stringify(json) : '', json };
    } catch {
      return { rawText: '', json: null };
    }
  }
  return { rawText: '', json: null };
}

async function request(operation: string, path: string, init: RequestInit): Promise<unknown> {
  const key = apiKey(); // Lança InfrastructureError fora do try/catch para não ser mascarado como falha de rede

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
  } catch (cause) {
    throw await providerFailure('AbacatePay', operation, cause, {
      message: 'Falha ao contatar a AbacatePay.',
    });
  }

  const { rawText, json } = await readAbacateResponse(res);

  if (!res.ok || !json?.success || !json.data) {
    throw await providerFailure('AbacatePay', operation, res, {
      message: json?.error ?? 'Falha ao processar pagamento com a AbacatePay.',
      body: rawText,
    });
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
    idempotencyKey?: string;
  }): Promise<PixCharge> {
    if (input.description !== undefined) {
      const parsed = pixDescriptionSchema.safeParse(input.description);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Descrição do PIX inválida.', {
          description: input.description,
        });
      }
    }
    const raw = isMocked() ? mockCharge(input.expiresIn) : await createRealCharge(input);
    const charge = parseProviderResponse('AbacatePay', pixChargeSchema, raw);
    assertChargeMatchesTier(charge);
    return charge;
  }

  /**
   * Reads a charge's current status. Mocked mode reports `PAID` for a charge
   * `simulatePayment` (or a test, via `markMockChargePaid`) marked paid, and
   * `PENDING` otherwise — see `abacatepay.mock.ts`.
   */
  static async checkCharge(chargeId: string): Promise<ChargeStatus> {
    const raw = isMocked()
      ? {
          id: chargeId,
          status: (await isMockChargePaid(chargeId)) ? 'PAID' : 'PENDING',
          expiresAt: new Date().toISOString(),
        }
      : await request('checkCharge', `/transparents/check?id=${encodeURIComponent(chargeId)}`, { method: 'GET' });
    return parseProviderResponse('AbacatePay', chargeStatusSchema, raw);
  }

  /** Dev-mode only: marks a charge as paid without a real PIX transfer. */
  static async simulatePayment(chargeId: string): Promise<ChargeStatus> {
    if (isMocked()) await markMockChargePaid(chargeId);
    const raw = isMocked()
      ? { id: chargeId, status: 'PAID', expiresAt: new Date().toISOString() }
      : await request('simulatePayment', `/transparents/simulate-payment?id=${encodeURIComponent(chargeId)}`, { method: 'POST' });
    return parseProviderResponse('AbacatePay', chargeStatusSchema, raw);
  }
}

/** `MOCK_ABACATEPAY`'s canned charge — the raw payload, validated like a real one. */
function mockCharge(expiresIn: number | undefined): unknown {
  const expiresInSeconds = expiresIn ?? 3600;
  return {
    id: `mock_${crypto.randomUUID()}`,
    status: 'PENDING',
    brCode: '00020126-mock-br-code',
    brCodeBase64: 'data:image/png;base64,mock',
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    devMode: true,
  };
}

/**
 * AbacatePay has one host for both modes — the key decides — so the tier is
 * enforced on each created charge instead (`environment-tiers` D3): a live
 * charge outside production, or a dev-mode charge in production, means the
 * wrong key is configured. Refused before its QR is ever shown.
 */
function assertChargeMatchesTier(charge: PixCharge): void {
  if (isSandboxTier() && !charge.devMode) {
    throw new InfrastructureError(
      'ABACATEPAY_API_KEY é uma chave de produção, mas este ambiente só pode usar a chave de dev mode.',
    );
  }
  if (!isSandboxTier() && charge.devMode) {
    throw new InfrastructureError('ABACATEPAY_API_KEY é uma chave de dev mode, mas este ambiente é produção.');
  }
}

async function createRealCharge(input: {
  amount: number;
  externalId: string;
  description?: string;
  expiresIn?: number;
  idempotencyKey?: string;
}): Promise<unknown> {
  return request('createPixCharge', '/transparents/create', {
    method: 'POST',
    headers: input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : undefined,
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
