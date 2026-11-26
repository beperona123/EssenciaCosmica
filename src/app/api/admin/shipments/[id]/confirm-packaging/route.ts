import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ShipmentService } from '@/services/shipping/shipment.service';

/**
 * Records that an admin reviewed (and, if needed, corrected) a shipment's
 * packages before dispatch — see "Packaging review before dispatch"
 * (design D8). Required once per shipment before `ShipmentService.dispatch`
 * will call SuperFrete for it.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const updated = await ShipmentService.confirmPackaging(id, userId);

  return NextResponse.json({ data: updated }, { status: 200 });
});
