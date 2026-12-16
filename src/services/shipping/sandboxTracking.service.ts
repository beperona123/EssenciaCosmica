import { z } from 'zod';
import { db } from '@/prisma/db';
import { AuthorizationError, ConflictError, ExternalServiceError, NotFoundError } from '@/lib/errors';
import { isSandboxTier, publicAppUrl } from '@/lib/env';
import { buildSuperFreteWebhookEvent, signSuperFreteWebhookBody } from './devShipmentSimulator';

// O sandbox da SuperFrete não avança etiquetas após generated, então simulamos posted e delivered
const STEPS = ['order.posted', 'order.delivered'] as const;
const TERMINAL_REFUSED = new Set(['CANCELLED', 'EXPIRED', 'RETURNED']);
const MINUTE_MS = 60_000;

export interface SandboxTrackingResult {
  shipmentId: string;
  alreadyDelivered: boolean;
  events: string[];
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function wasIgnored(body: string): boolean {
  const parsed = z.object({ ignored: z.literal(true) }).safeParse(safeJson(body));
  return parsed.success;
}

function safeJson(body: string): unknown {
  if (!body.trim().startsWith('{')) return null;
  try {
    return JSON.parse(body) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/**
 * Simula em sandbox a progressão de rastreio assinando `order.posted` e `order.delivered`
 * com `SUPERFRETE_WEBHOOK_SECRET` e enviando ao webhook público `/api/webhooks/superfrete`.
 * Timestamps derivam do envio para chamadas repetidas serem absorvidas pela deduplicação; recusado em produção.
 */
export class SandboxTrackingService {
  static async simulate(shipmentId: string): Promise<SandboxTrackingResult> {
    if (!isSandboxTier()) {
      throw new AuthorizationError('Simulação de rastreio indisponível em produção.');
    }

    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    if (!shipment) throw new NotFoundError('Envio não encontrado.');
    if (shipment.provider !== 'superfrete' || !shipment.superfreteOrderId) {
      throw new ConflictError('Este envio ainda não tem etiqueta da SuperFrete.', 'SHIPMENT_WITHOUT_LABEL');
    }
    if (shipment.status === 'DELIVERED') {
      return { shipmentId, alreadyDelivered: true, events: [] };
    }
    if (TERMINAL_REFUSED.has(shipment.status)) {
      throw new ConflictError('Este envio foi encerrado e não pode mais receber rastreio.', 'SHIPMENT_CLOSED');
    }

    const base = toDate(shipment.packagingConfirmedAt) ?? toDate(shipment.createdAt) ?? new Date(0);
    const url = `${publicAppUrl()}/api/webhooks/superfrete`;

    for (const [index, name] of STEPS.entries()) {
      const event = buildSuperFreteWebhookEvent({
        name,
        superfreteOrderId: shipment.superfreteOrderId,
        tracking: shipment.trackingCode ?? null,
        trackingUrl: shipment.trackingUrl ?? null,
        orderId: shipment.orderId,
        timestamp: new Date(base.getTime() + (index + 1) * MINUTE_MS),
      });
      const body = JSON.stringify(event);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-me-signature': signSuperFreteWebhookBody(body) },
        body,
      });
      const ignored = wasIgnored(await response.text());
      if (!response.ok || ignored) {
        throw new ExternalServiceError(
          `The app webhook did not apply the simulated ${name} (HTTP ${response.status}${ignored ? ', ignored' : ''})`,
          { userMessage: 'Não foi possível simular o rastreio deste envio. Tente novamente.' },
        );
      }
    }

    return { shipmentId, alreadyDelivered: false, events: [...STEPS] };
  }
}
