import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { OrderService } from '@/services/orders/order.service';

/**
 * One of the authenticated buyer's own orders: items, sorted status history,
 * and the `OrderPromotion` breakdown. Not-found (never forbidden) for an id
 * that belongs to a different user.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const order = await OrderService.getForUser(userId, id);
  return NextResponse.json({ data: order }, { status: 200, headers: { 'Cache-Control': 'private, no-store' } });
});
