import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { OrderRecreationService } from '@/services/orders/order-recreation.service';
import { correctedAddressSchema } from '@/schemas/address.schema';

const recreateSchema = z.object({
  correctedAddress: correctedAddressSchema.optional(),
});

/**
 * Clones the referenced order into a new already-paid order — see
 * `order-recreation` spec. Takes no line items or prices from the request,
 * only an optional corrected address (the only controlled admin order-
 * creation path — see `admin-orders` "No create or delete").
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const rawBody = await req.text();
  const parsed = recreateSchema.safeParse(rawBody ? JSON.parse(rawBody) : {});
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const result = await OrderRecreationService.recreate(id, {
    actorUserId: userId,
    correctedAddress: parsed.data.correctedAddress,
  });

  return NextResponse.json({ data: { id: result.id } }, { status: 200 });
});
