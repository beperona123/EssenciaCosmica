import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { ShipmentService } from '@/services/shipping/shipment.service';

const dispatchSchema = z.object({
  shipmentIds: z.array(z.string().min(1)).min(1, 'Informe ao menos um envio.'),
});

/**
 * The manual, bulk "Despachar" action — buys the SuperFrete label for every
 * eligible shipment under the preflight guards in `ShipmentService.dispatch`
 * (design D3). Per-shipment failures are collected, never thrown.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAdmin(req);

  const body = await req.json();
  const parsed = dispatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Requisição inválida.');

  const results = await ShipmentService.dispatch(parsed.data.shipmentIds, { actorUserId: userId });
  return NextResponse.json({ data: results }, { status: 200 });
});
