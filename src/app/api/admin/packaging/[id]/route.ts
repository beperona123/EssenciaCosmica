import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';

const updatePackagingSchema = z.object({
  name: z.string().min(1).optional(),
  innerHeightMm: z.number().int().positive().optional(),
  innerWidthMm: z.number().int().positive().optional(),
  innerLengthMm: z.number().int().positive().optional(),
  maxWeightGrams: z.number().int().positive().optional(),
  emptyWeightGrams: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

// No DELETE handler: a `PackagingOption` is retired via `PATCH { isActive: false }`
// (see packaging-catalog spec, "No hard delete") rather than removed.

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const option = await db.orm.public.PackagingOption.where({ id }).include('productOverrides').first();
  if (!option) throw new NotFoundError('Embalagem não encontrada.');

  return NextResponse.json({ data: option }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.PackagingOption.where({ id }).first();
  if (!existing) throw new NotFoundError('Embalagem não encontrada.');

  const body = await req.json();
  const parsed = updatePackagingSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const updated = await db.orm.public.PackagingOption.where({ id }).update({
    ...parsed.data,
    isPlaceholder: false,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: updated }, { status: 200 });
});
