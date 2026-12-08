import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { withUserMessages } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { withIdempotency } from '@/lib/idempotency';
import { enforceOrderRateLimit } from '@/services/orders/orderRateLimit';
import { PixChargeService } from '@/services/payments/pix-charge.service';

/**
 * Returns the Pix charge for one of the caller's own `AWAITING_PAYMENT`
 * orders: the first call creates it (201), every later call returns the same
 * stored charge (200) until its deadline. The order's `id` is AbacatePay's
 * `externalId`, so the payment-confirmation webhook maps the charge straight
 * back to it.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  await enforceOrderRateLimit('pix', userId, getClientIp(req));
  const { id } = await context!.params;

  return withIdempotency(req, userId, 'POST /api/orders/[id]/pix', { orderId: id }, async () => {
    // Storefront: the provider is never named (user-facing-errors).
    const { charge, created } = await withUserMessages(PixChargeService.getOrCreate(userId, id), {
      EXTERNAL_SERVICE_ERROR: 'Não foi possível gerar o Pix agora. Tente novamente em instantes.',
    });

    return NextResponse.json(
      { data: charge },
      { status: created ? 201 : 200, headers: { 'Cache-Control': 'private, no-store' } },
    );
  });
});
