import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { INITIAL_ORDER_STATUS, orderStatusSchema } from '@/lib/constants/order-status';
import crypto from 'crypto';

const updateStatusSchema = z.object({
  status: orderStatusSchema,
});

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
    { data: { ...order, promotions, statusHistory: sortedHistory } },
    { status: 200 }
  );
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Order.where({ id }).first();
  if (!existing) throw new NotFoundError('Pedido não encontrado.');

  const body = await req.json();
  const parsed = updateStatusSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Status inválido');

  const { status } = parsed.data;

  // Payment approval belongs to the gateway alone: an admin can never move an
  // order out of AWAITING_PAYMENT — not even to PAYMENT_APPROVED (see spec,
  // "Manual approval is blocked").
  if (existing.status === INITIAL_ORDER_STATUS && status !== INITIAL_ORDER_STATUS) {
    throw new ValidationError('Apenas o gateway pode aprovar pagamento.');
  }

  await db.orm.public.Order.where({ id }).update({ status, updatedAt: new Date() });

  // Record status history
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId: id,
    status,
  });

  const updated = await db.orm.public.Order.where({ id }).first();
  return NextResponse.json({ data: updated }, { status: 200 });
});
