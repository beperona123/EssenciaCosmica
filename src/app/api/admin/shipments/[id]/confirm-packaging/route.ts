import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ShipmentService } from '@/services/shipping/shipment.service';

// Registra revisão de embalagem exigida uma vez por envio antes de ShipmentService.dispatch chamar a SuperFrete
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const updated = await ShipmentService.confirmPackaging(id, userId);

  return NextResponse.json({ data: updated }, { status: 200 });
});
