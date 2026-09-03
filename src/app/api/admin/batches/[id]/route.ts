import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';

const updateBatchSchema = z.object({
  totalQuantity: z.number().int().min(1).optional(),
  availableQuantity: z.number().int().min(0).optional(),
  preSalePrice: z.number().positive().nullable().optional(),
  regularPrice: z.number().positive().optional(),
  launchDate: z.string().datetime().nullable().optional(),
  status: z.enum(['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT']).optional(),
});

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const batch = await db.orm.public.Batch.where({ id }).include('product').first();
  if (!batch) throw new NotFoundError('Lote não encontrado.');

  return NextResponse.json({ data: batch }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Batch.where({ id }).first();
  if (!existing) throw new NotFoundError('Lote não encontrado.');

  const body = await req.json();
  const parsed = updateBatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const updated = await db.orm.public.Batch.where({ id }).update({
    ...parsed.data,
    launchDate: parsed.data.launchDate !== undefined
      ? (parsed.data.launchDate ? new Date(parsed.data.launchDate) : null)
      : undefined,
  });

  return NextResponse.json({ data: updated }, { status: 200 });
});

export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Batch.where({ id }).first();
  if (!existing) throw new NotFoundError('Lote não encontrado.');

  await db.orm.public.Batch.where({ id }).delete();
  return NextResponse.json({ success: true }, { status: 200 });
});
