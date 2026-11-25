import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, InfrastructureError } from '@/lib/errors';
import { logWarn } from '@/lib/log';
import { ShipmentService, buildShipmentEventDedupeKey } from '@/services/shipping/shipment.service';

const tagSchema = z.object({ name: z.string().nullish(), value: z.string().nullish() });

/**
 * The envelope SuperFrete really sends (captured from the sandbox, 2026-11-24): the event name is in
 * `event`, and `data.tags` is an index-keyed object whose `order_id` entry carries our order id in `value`.
 */
const webhookSchema = z.object({
  event: z.string().min(1),
  data: z.object({
    id: z.string().min(1),
    status: z.string().nullish(),
    tracking: z.string().nullish(),
    tracking_url: z.string().nullish(),
    tags: z.union([z.array(tagSchema), z.record(z.string(), tagSchema)]).nullish(),
    created_at: z.string().nullish(),
    paid_at: z.string().nullish(),
    generated_at: z.string().nullish(),
    posted_at: z.string().nullish(),
    delivered_at: z.string().nullish(),
    canceled_at: z.string().nullish(),
    expired_at: z.string().nullish(),
  }),
});

type WebhookData = z.infer<typeof webhookSchema>['data'];

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Our order id: the `value` of the `order_id` tag, as sent to `/cart` (`ShipmentService.buyLabel`). */
function pickOrderId(data: WebhookData): string | null {
  const tag = Object.values(data.tags ?? {}).find((t) => t.name === 'order_id' && t.value);
  return tag?.value ?? null;
}

/** Acknowledges an event nothing can be done with; the log carries no payload values beyond the event name and the provider's order id. */
function ignore(reason: string) {
  logWarn('webhooks/superfrete', `Event ignored: ${reason}`);
  return NextResponse.json({ ignored: true }, { status: 200 });
}

/** Best-effort event timestamp for the dedupe key / `occurredAt` — the field matching the event, falling back to `created_at`. */
function pickEventTimestamp(name: string, data: WebhookData): string | null {
  const key = name.replace(/^order\./, '').toLowerCase();
  const byEvent: Partial<Record<string, string | null | undefined>> = {
    released: data.paid_at,
    generated: data.generated_at,
    posted: data.posted_at,
    delivered: data.delivered_at,
    cancelled: data.canceled_at,
    canceled: data.canceled_at,
  };
  return byEvent[key] ?? data.created_at ?? null;
}

/**
 * SuperFrete carrier tracking webhook — see `shipment-tracking` spec "The
 * SuperFrete webhook is verified and idempotent" and design D2. Fails closed
 * when `SUPERFRETE_WEBHOOK_SECRET` is unset; verifies `X-ME-Signature`
 * (HMAC-SHA256 of the exact raw body, hex, constant-time compared) before
 * ever parsing the body. An event for no known shipment, an unparseable one
 * (both logged) or a duplicate `dedupeKey` is acknowledged (`200`) without side
 * effects.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const secret = process.env.SUPERFRETE_WEBHOOK_SECRET;
  if (!secret) throw new InfrastructureError('Webhook da SuperFrete não configurado.');

  const raw = await req.text();
  const hmac = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const provided = req.headers.get('x-me-signature') ?? '';
  if (!provided || !timingSafeEqualStrings(hmac, provided)) {
    throw new AuthenticationError('Assinatura ausente ou inválida.', 'AUTHENTICATION_ERROR', 'signature-mismatch');
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return ignore('body is not JSON');
  }
  const parsed = webhookSchema.safeParse(json);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    return ignore(`unexpected payload, invalid fields: ${fields}`);
  }
  const { event: name, data } = parsed.data;

  const shipment = await ShipmentService.findForCarrierEvent({
    name,
    superfreteOrderId: data.id,
    orderId: pickOrderId(data),
  });
  if (!shipment) {
    return ignore(`no shipment for ${name} (SuperFrete order ${data.id})`);
  }

  const rawCode = data.status ?? null;
  const occurredAt = pickEventTimestamp(name, data);
  const dedupeKey = buildShipmentEventDedupeKey({
    superfreteOrderId: data.id,
    event: name,
    timestamp: occurredAt,
    rawCode,
  });

  const { id: eventId, duplicate, applied } = await ShipmentService.appendEvent({
    shipmentId: shipment.id,
    source: 'WEBHOOK',
    superfreteEvent: name,
    rawCode,
    payloadJson: parsed.data,
    occurredAt,
    dedupeKey,
  });
  // The code is saved even for an event already applied: a repeated status may be the first to carry it.
  await ShipmentService.saveCarrierTracking(shipment.id, { name, data });
  if (duplicate && applied) {
    return NextResponse.json({ duplicate: true }, { status: 200 });
  }

  // A stored event never applied is the provider's retry of a delivery that crashed after the insert.
  await ShipmentService.applyCarrierEvent(shipment.id, eventId, { name, data }, { retry: duplicate, source: 'WEBHOOK' });

  return NextResponse.json({ ok: true }, { status: 200 });
});
