import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { INITIAL_ORDER_STATUS, orderStatusSchema } from '@/lib/constants/order-status';
import crypto from 'crypto';

import { OrderService } from '@/services/orders/order.service';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';

const updateStatusSchema = z.object({
  status: orderStatusSchema,
  reason: z.string().optional(),
}).refine(
  (data) => data.status !== 'CANCELLED' || (data.status === 'CANCELLED' && typeof data.reason === 'string' && data.reason.trim().length > 0),
  { message: 'Motivo é obrigatório para cancelamento', path: ['reason'] }
).refine(
  (data) => data.status === 'CANCELLED' || typeof data.reason === 'undefined',
  { message: 'Motivo só deve ser informado em caso de cancelamento', path: ['reason'] }
);

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const order = await db.orm.public.Order
    .where({ id })
    .include('orderItems')
    .include('user')
    .include('promotions')
    .first();

  if (!order) throw new NotFoundError('Pedido não encontrado.');

  // Best-effort: resolve the order here if its PIX deadline has passed.
  // Runs before the status-history read below so a fresh history row
  // (appended by cancelOrder/confirmPayment) is picked up in the same
  // response. Never throws — a provider error leaves the order unchanged.
  const reconciled = await PaymentExpiryService.reconcile(order);

  const statusHistory = await db.orm.public.OrderStatusHistory
    .where({ orderId: id })
    .all();

  const sortedHistory = [...statusHistory].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  // Immutable per-order promotion snapshot (`OrderPromotion`), oldest first.
  const promotions = [...(order.promotions ?? [])]
    .map((p) => ({
      id: p.id,
      promotionId: p.promotionId ?? null,
      code: p.code ?? null,
      name: p.name,
      discountType: p.discountType,
      value: Number(p.value),
      targetType: p.targetType,
      appliedAmount: Number(p.appliedAmount),
      createdAt: String(p.createdAt),
    }))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  return NextResponse.json(
    { data: { ...order, ...reconciled, promotions, statusHistory: sortedHistory } },
    { status: 200 }
  );
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Order.where({ id }).first();
  if (!existing) throw new NotFoundError('Pedido não encontrado.');

  const body = await req.json();
  const parsed = updateStatusSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Status inválido');

  const { status, reason } = parsed.data;

  let result;
  if (status === 'CANCELLED') {
    result = await OrderService.cancelOrder(id, reason!, { actor: 'admin', actorUserId: userId });
  } else {
    result = await OrderService.advanceStatus(id, status, { actorUserId: userId });
  }

  return NextResponse.json({ data: result.order }, { status: 200 });
});
