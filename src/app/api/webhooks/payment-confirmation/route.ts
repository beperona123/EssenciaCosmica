import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, InfrastructureError, ValidationError } from '@/lib/errors';
import { logWarn } from '@/lib/log';
import { isValidAbacatePaySignature } from '@/services/payments/abacatepay-webhook-signature';
import { PaymentConfirmationService } from '@/services/payments/payment-confirmation.service';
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

const WEBHOOK_PATH = '/api/webhooks/payment-confirmation';

type RefusalReason = 'bad-json' | 'schema-mismatch' | 'event-not-handled' | 'missing-external-id';

/**
 * One warning for a delivery we reject or acknowledge without acting on (`fix-webhook-ignore-logging`).
 * Only a fixed reason, the status and the constant path: never the body, a header, the secret or the
 * signature. Best-effort, so a failing log cannot change the response.
 */
function logRefusal(status: number, reason: RefusalReason): void {
  try {
    logWarn('Webhook', `POST ${WEBHOOK_PATH} status=${status} reason=${reason}`);
  } catch {
    // The response is the contract; the log is not.
  }
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * AbacatePay webhook: `AWAITING_PAYMENT → PAYMENT_APPROVED` on a completed PIX
 * charge (`abacatepay-webhook-signature-verification`).
 *
 * - **Authentication:** the `X-Webhook-Secret` header, compared in constant
 *   time with `ABACATEPAY_WEBHOOK_SECRET` before the body is read. Fails closed
 *   when that env var is unset. AbacatePay also appends the secret as a
 *   `?webhookSecret=` query to every delivery; that copy is never read (D1),
 *   and webhook requests are kept out of the request log (D7, `next.config.ts`).
 * - **Integrity:** `X-Webhook-Signature`, an HMAC of the exact raw body under
 *   AbacatePay's *published* key. Anyone can compute it, so it proves the body
 *   is an unaltered AbacatePay delivery, not who sent it (D2).
 * - **Proof of payment:** `PaymentConfirmationService` approves only after
 *   AbacatePay's API reports the order's own stored charge as paid (D5).
 *
 * See https://docs.abacatepay.com/pages/webhooks.
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const secret = process.env.ABACATEPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new InfrastructureError('Webhook de pagamento não configurado.');
  }

  const provided = req.headers.get('x-webhook-secret');
  if (!provided || !timingSafeEqualStrings(provided, secret)) {
    throw new AuthenticationError('Assinatura ausente ou inválida.');
  }

  // One read: the signature is checked over exactly the bytes that are parsed (D3).
  const rawBody = await req.text();
  if (!isValidAbacatePaySignature(rawBody, req.headers.get('x-webhook-signature'))) {
    throw new AuthenticationError('Assinatura ausente ou inválida.');
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    logRefusal(400, 'bad-json');
    throw new ValidationError('Corpo da requisição inválido.');
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    logRefusal(400, 'schema-mismatch');
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
  }

  const externalId = parsed.data.data.transparent?.externalId;
  if (parsed.data.event !== CONFIRMING_EVENT || !externalId) {
    // The event type is checked first, so an unhandled event that also lacks an id is `event-not-handled`.
    logRefusal(200, parsed.data.event !== CONFIRMING_EVENT ? 'event-not-handled' : 'missing-external-id');
    return NextResponse.json({ ignored: true }, { status: 200 });
  }

  // Approves only after AbacatePay's API reports the order's own stored charge as paid (D5).
  const { order, changed } = await PaymentConfirmationService.confirmFromWebhook(externalId);

  // Best-effort fulfilment pipeline (quote relock, shipment draft, NF-e
  // emission) — never blocks the webhook's 200; each step's own failure is
  // isolated and raises an operator task. See design D4.
  if (changed) {
    await FulfilmentOrchestrator.onPaymentApproved(order.id);
  }

  return NextResponse.json({ data: order, changed }, { status: 200 });
});
