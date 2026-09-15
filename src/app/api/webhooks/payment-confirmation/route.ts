import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { AuthenticationError, InfrastructureError, ValidationError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';
import { FiscalService, raiseAdminTask } from '@/services/fiscal/fiscal.service';

/**
 * AbacatePay webhook event we act on: a completed PIX ("transparent
 * checkout") payment. Every other event type is acknowledged (200) and
 * ignored — see https://docs.abacatepay.com/pages/webhooks/reference.
 */
const CONFIRMING_EVENT = 'transparent.completed';

const payloadSchema = z.object({
  id: z.string().min(1),
  event: z.string().min(1),
  data: z.object({
    externalId: z.string().min(1).nullable(),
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

  if (parsed.data.event !== CONFIRMING_EVENT || !parsed.data.data.externalId) {
    return NextResponse.json({ ignored: true }, { status: 200 });
  }

  const { order, changed } = await OrderService.confirmPayment(parsed.data.data.externalId);

  // NF-e emission is best-effort here and never blocks the webhook's 200 —
  // `FiscalService.emitForOrder` already marks the `FiscalDocument` ERROR
  // before rethrowing on a provider failure; this just logs and raises the
  // operator task the spec requires. `superfrete-shipment-dispatch` will
  // move this call into the fulfilment orchestrator (design.md).
  if (changed) {
    await FiscalService.emitForOrder(order.id).catch((err: unknown) => {
      console.error(`[FiscalService] emitForOrder failed for order ${order.id}:`, err);
      return raiseAdminTask({
        orderId: order.id,
        title: 'Falha ao emitir NF-e após aprovação de pagamento',
        detail: err instanceof Error ? err.message : 'Falha ao emitir NF-e.',
      });
    });
  }

  return NextResponse.json({ data: order, changed }, { status: 200 });
});
