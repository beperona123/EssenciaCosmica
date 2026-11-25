import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, InfrastructureError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { ShipmentService, buildShipmentEventDedupeKey } from '@/services/shipping/shipment.service';

const webhookSchema = z.object({
  name: z.string().min(1),
  data: z.object({
    id: z.string().min(1),
    status: z.string().nullish(),
    tracking: z.string().nullish(),
    tracking_url: z.string().nullish(),
    tags: z.array(z.object({ tag: z.string() })).optional(),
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
 * ever parsing the body. An event for no known shipment, or a duplicate
 * `dedupeKey`, is acknowledged (`200`) without side effects.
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
    return NextResponse.json({ ignored: true }, { status: 200 });
  }
  const parsed = webhookSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ignored: true }, { status: 200 });
  }
  const { name, data } = parsed.data;

  let shipment = await db.orm.public.Shipment.where({ superfreteOrderId: data.id }).first();
  if (!shipment) {
    for (const t of data.tags ?? []) {
      const order = await db.orm.public.Order.where({ id: t.tag }).first();
      if (!order) continue;
      shipment = await db.orm.public.Shipment.where({ orderId: order.id, type: 'ORIGINAL' }).first();
      if (shipment) break;
    }
  }
  if (!shipment) {
    return NextResponse.json({ ignored: true }, { status: 200 });
  }

  const rawCode = data.status ?? null;
  const occurredAt = pickEventTimestamp(name, data);
  const dedupeKey = buildShipmentEventDedupeKey({
    superfreteOrderId: data.id,
    event: name,
    timestamp: occurredAt,
    rawCode,
  });

  const { id: eventId, duplicate } = await ShipmentService.appendEvent({
    shipmentId: shipment.id,
    source: 'WEBHOOK',
    superfreteEvent: name,
    rawCode,
    payloadJson: parsed.data,
    occurredAt,
    dedupeKey,
  });
  if (duplicate) {
    return NextResponse.json({ duplicate: true }, { status: 200 });
  }

  await ShipmentService.applyCarrierEvent(shipment.id, eventId, { name, data });

  return NextResponse.json({ ok: true }, { status: 200 });
});
