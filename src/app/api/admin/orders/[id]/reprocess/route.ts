import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { FulfilmentOrchestrator } from '@/services/orders/fulfilmentOrchestrator';

/**
 * Manual re-run of the post-payment-approval pipeline (quote relock,
 * shipment draft; the NF-e is requested on separation or by "Emitir NF-e",
 * see nfe-at-dispatch) — for an order whose automatic run
 * failed a step and left an `AdminTask` behind. Best-effort: never throws,
 * see design D4.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const order = await db.orm.public.Order.where({ id }).first();
  if (!order) throw new NotFoundError('Pedido não encontrado.');

  await FulfilmentOrchestrator.onPaymentApproved(id);

  const updated = await db.orm.public.Order.where({ id }).first();
  return NextResponse.json({ data: updated }, { status: 200 });
});
