import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError } from '@/lib/errors';
import { db } from '@/prisma/db';

/**
 * Records that an admin reviewed (and, if needed, corrected) a shipment's
 * packages before dispatch — see "Packaging review before dispatch"
 * (design D8). Required once per shipment before `ShipmentService.dispatch`
 * will call SuperFrete for it.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const shipment = await db.orm.public.Shipment.where({ id }).first();
  if (!shipment) throw new NotFoundError('Envio não encontrado.');

  const updated = await db.orm.public.Shipment.where({ id }).update({
    packagingConfirmedAt: new Date(),
    packagingConfirmedByUserId: userId,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: updated }, { status: 200 });
});
