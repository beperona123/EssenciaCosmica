import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';

const updateOverrideSchema = z.object({
  fits: z.boolean().optional(),
  maxQuantity: z.number().int().positive().nullable().optional(),
});

type Params = { params: Promise<{ id: string; overrideId: string }> };

async function findOverride(packagingOptionId: string, overrideId: string) {
  return db.orm.public.PackagingOptionProduct.where({ id: overrideId, packagingOptionId }).first();
}

export const PATCH = apiHandler(async (req: NextRequest, context?: Params) => {
  await requireAdmin(req);
  const { id: packagingOptionId, overrideId } = await context!.params;

  const existing = await findOverride(packagingOptionId, overrideId);
  if (!existing) throw new NotFoundError('Exceção não encontrada.');

  const body = await req.json();
  const parsed = updateOverrideSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const updated = await db.orm.public.PackagingOptionProduct.where({ id: overrideId }).update({
    ...parsed.data,
    maxQuantity: parsed.data.maxQuantity !== undefined ? parsed.data.maxQuantity : undefined,
  });

  return NextResponse.json({ data: updated }, { status: 200 });
});

/**
 * Removes ("deactivates") a product fit override. `PackagingOptionProduct`
 * has no `isActive` flag — unlike a box, an override is just an exception
 * row, so retiring it means deleting it and letting the volume heuristic
 * decide again.
 */
export const DELETE = apiHandler(async (req: NextRequest, context?: Params) => {
  await requireAdmin(req);
  const { id: packagingOptionId, overrideId } = await context!.params;

  const existing = await findOverride(packagingOptionId, overrideId);
  if (!existing) throw new NotFoundError('Exceção não encontrada.');

  await db.orm.public.PackagingOptionProduct.where({ id: overrideId }).delete();

  return NextResponse.json({ success: true }, { status: 200 });
});
