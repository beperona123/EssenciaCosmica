import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { ShipmentService } from '@/services/shipping/shipment.service';

const reassignSchema = z.object({ packagingOptionId: z.string().min(1) });
const overrideSchema = z.object({
  weightGrams: z.number().int().positive(),
  heightMm: z.number().int().positive(),
  widthMm: z.number().int().positive(),
  lengthMm: z.number().int().positive(),
});
const bodySchema = z.union([reassignSchema, overrideSchema]);

// Reatribui caixa do catálogo ou aplica override manual (limpa packagingOptionId) e zera packagingConfirmedAt do envio
export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string; packageId: string }> }) => {
  await requireAdmin(req);
  const { id: shipmentId, packageId } = await context!.params;

  const parsed = bodySchema.safeParse(await req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Requisição inválida.');

  const updated = await ShipmentService.updatePackage(shipmentId, packageId, parsed.data);

  return NextResponse.json({ data: updated }, { status: 200 });
});
