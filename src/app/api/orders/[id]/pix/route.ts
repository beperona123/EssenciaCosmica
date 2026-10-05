import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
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
  const { id } = await context!.params;

  const { charge, created } = await PixChargeService.getOrCreate(userId, id);

  return NextResponse.json({ data: charge }, { status: created ? 201 : 200 });
});
