import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, InfrastructureError, ValidationError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';
import { FulfilmentOrchestrator } from '@/services/orders/fulfilmentOrchestrator';

/**
 * AbacatePay webhook event we act on: a completed PIX ("transparent
 * checkout") payment. Every other event type is acknowledged (200) and
 * ignored — see https://docs.abacatepay.com/pages/webhooks/reference.
 */
const CONFIRMING_EVENT = 'transparent.completed';

/**
 * The fields we read from AbacatePay's `apiVersion: 2` body: the order id is
 * `data.transparent.externalId` (captured from a real dev-mode delivery,
 * `tests/abacatepayWebhookEvent.ts`). `transparent` is optional because other
 * event types carry other objects; they are acknowledged and ignored.
 */
const payloadSchema = z.object({
  id: z.string().min(1),
  event: z.string().min(1),
  data: z.object({
    transparent: z
      .object({
        // Checked after the event type, so an event we ignore never fails parsing over it.
        externalId: z.string().nullish(),
      })
      .optional(),
  }),
});

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * AbacatePay webhook: `AWAITING_PAYMENT → PAYMENT_APPROVED` on a completed PIX
 * charge. AbacatePay authenticates callbacks with a secret appended to the
 * registered URL's query string (`?webhookSecret=...`) — see
 * https://docs.abacatepay.com/pages/webhooks/reference. Fails closed when our
 * side of that secret (`ABACATEPAY_WEBHOOK_SECRET`) is unset.
 *
 * NOTE: AbacatePay's dashboard may additionally surface an
 * `X-Webhook-Signature` HMAC header for this endpoint; the exact header name
 * and signed payload were not pinned down from their docs at implementation
 * time, so it isn't verified here yet. Confirm from your dashboard's webhook
 * setup screen and add it alongside the query-secret check if present.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const secret = process.env.ABACATEPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new InfrastructureError('Webhook de pagamento não configurado.');
  }

  const provided = req.nextUrl.searchParams.get('webhookSecret');
  if (!provided || !timingSafeEqualStrings(provided, secret)) {
    throw new AuthenticationError('Assinatura ausente ou inválida.');
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ValidationError('Corpo da requisição inválido.');
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const externalId = parsed.data.data.transparent?.externalId;
  if (parsed.data.event !== CONFIRMING_EVENT || !externalId) {
    return NextResponse.json({ ignored: true }, { status: 200 });
  }

  const { order, changed } = await OrderService.confirmPayment(externalId);

  // Best-effort fulfilment pipeline (quote relock, shipment draft, NF-e
  // emission) — never blocks the webhook's 200; each step's own failure is
  // isolated and raises an operator task. See design D4.
  if (changed) {
    await FulfilmentOrchestrator.onPaymentApproved(order.id);
  }

  return NextResponse.json({ data: order, changed }, { status: 200 });
});
