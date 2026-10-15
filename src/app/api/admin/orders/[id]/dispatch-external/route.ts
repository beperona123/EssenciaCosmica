import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { dispatchExternalSchema } from '@/features/admin/schemas/dispatch-external.schema';
import { ShipmentService } from '@/services/shipping/shipment.service';

/**
 * "Despachei por fora" (`manual-fulfilment` D4): records a dispatch done
 * outside the system — `{ superfreteOrderId }` or `{ carrier, trackingCode }`
 * — and moves the order to `SHIPPED`, which emails the buyer.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const body = await req.json().catch(() => {
    throw new ValidationError('Corpo da requisição inválido.');
  });
  const parsed = dispatchExternalSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados do despacho inválidos.');

  const shipment = await ShipmentService.recordExternalDispatch(id, parsed.data, { actorUserId: userId });
  return NextResponse.json({ data: shipment }, { status: 200 });
});
