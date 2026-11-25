import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { assertPackagingOpen } from '@/services/shipping/shipment.service';
import { CORREIOS_BOUNDS } from '@/services/shipping/correiosBounds';

const reassignSchema = z.object({ packagingOptionId: z.string().min(1) });
const overrideSchema = z.object({
  weightGrams: z.number().int().positive(),
  heightMm: z.number().int().positive(),
  widthMm: z.number().int().positive(),
  lengthMm: z.number().int().positive(),
});
const bodySchema = z.union([reassignSchema, overrideSchema]);

/**
 * Reassigns a `ShipmentPackage` to a different catalog `PackagingOption`
 * (pulling its dims/weight) or accepts a manual weight/dims override
 * (clearing `packagingOptionId`) — see "Packaging review before dispatch"
 * (design D8). Either edit clears the parent shipment's
 * `packagingConfirmedAt` if it was already set, requiring re-confirmation.
 */
export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string; packageId: string }> }) => {
  await requireAdmin(req);
  const { id: shipmentId, packageId } = await context!.params;

  const pkg = await db.orm.public.ShipmentPackage.where({ id: packageId }).first();
  if (!pkg || pkg.shipmentId !== shipmentId) throw new NotFoundError('Pacote não encontrado.');

  const before = await db.orm.public.Shipment.where({ id: shipmentId }).first();
  if (before) assertPackagingOpen(before);

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Requisição inválida.');

  let patch: { packagingOptionId: string | null; weightGrams: number; heightMm: number; widthMm: number; lengthMm: number };

  if ('packagingOptionId' in parsed.data) {
    const option = await db.orm.public.PackagingOption.where({ id: parsed.data.packagingOptionId }).first();
    if (!option) throw new NotFoundError('Opção de embalagem não encontrada.');

    const contents = (pkg.contentsJson as Array<{ productId: string; quantity: number }> | null) ?? [];
    const products = await Promise.all(
      contents.map((c) => db.orm.public.Product.where({ id: c.productId }).first()),
    );
    const itemsWeight = contents.reduce((sum, c, i) => sum + (products[i]?.weightGrams ?? 0) * c.quantity, 0);
    const rawWeight = itemsWeight + option.emptyWeightGrams;

    const [lengthMm, widthMm, heightMm] = [option.innerHeightMm, option.innerWidthMm, option.innerLengthMm].sort((a, b) => b - a);

    patch = {
      packagingOptionId: option.id,
      weightGrams: Math.max(rawWeight, CORREIOS_BOUNDS.minKg * 1000),
      heightMm,
      widthMm,
      lengthMm,
    };
  } else {
    patch = {
      packagingOptionId: null,
      weightGrams: parsed.data.weightGrams,
      heightMm: parsed.data.heightMm,
      widthMm: parsed.data.widthMm,
      lengthMm: parsed.data.lengthMm,
    };
  }

  const updated = await db.orm.public.ShipmentPackage.where({ id: packageId }).update(patch);

  const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
  if (shipment?.packagingConfirmedAt) {
    await db.orm.public.Shipment.where({ id: shipmentId }).update({
      packagingConfirmedAt: null,
      packagingConfirmedByUserId: null,
      updatedAt: new Date(),
    });
  }

  return NextResponse.json({ data: updated }, { status: 200 });
});
