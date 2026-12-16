import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { FulfilmentOrchestrator } from '@/services/orders/fulfilmentOrchestrator';

// Reexecuta best-effort o pipeline pós-aprovação (cotação e rascunho de envio; NF-e segue na separação ou ação manual)
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const order = await db.orm.public.Order.where({ id }).first();
  if (!order) throw new NotFoundError('Pedido não encontrado.');

  await FulfilmentOrchestrator.onPaymentApproved(id);

  const updated = await db.orm.public.Order.where({ id }).first();
  return NextResponse.json({ data: updated }, { status: 200 });
});
