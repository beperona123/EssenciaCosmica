import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { OrderService } from '@/services/orders/order.service';

/**
 * The authenticated buyer cancels one of their own orders while it awaits
 * payment: stock and coupon reservations go back, the history records
 * "Cancelado pelo cliente". Another buyer's order answers 404; an order past
 * `AWAITING_PAYMENT` answers 409 `ORDER_NOT_CANCELLABLE`; cancelling twice
 * answers the same as the first call.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const { order } = await OrderService.cancelOwnOrder(userId, id);

  return NextResponse.json(
    { data: { id: order?.id ?? id, status: order?.status ?? 'CANCELLED' } },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
  );
});
