import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { OrderService } from '@/services/orders/order.service';

// Retorna 404 (nunca 403) para pedidos de outro usuário
export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const order = await OrderService.getForUser(userId, id);
  return NextResponse.json({ data: order }, { status: 200, headers: { 'Cache-Control': 'private, no-store' } });
});
