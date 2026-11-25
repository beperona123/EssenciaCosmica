import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ShipmentService } from '@/services/shipping/shipment.service';

/** `/tag/print` for a `LABEL_PURCHASED` shipment (moving it to `PRINTED`) or a `PRINTED` one (staying `PRINTED`). */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const [result] = await ShipmentService.printLabels([id]);
  return NextResponse.json({ data: result }, { status: 200 });
});
