import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';

const updateProductSchema = z.object({
  name: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  tarotCard: z.string().min(1).optional(),
  subtitle: z.string().nullable().optional(),
  description: z.string().min(1).optional(),
  ingredients: z.string().nullable().optional(),
  volume: z.string().nullable().optional(),
  fragrance: z.string().nullable().optional(),
  ritualGuidance: z.string().nullable().optional(),
});

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);

  const { id } = await context!.params;

  const product = await db.orm.public.Product
    .where({ id })
    .include('productMedia')
    .include('batches')
    .first();

  if (!product) {
    throw new NotFoundError('Produto não encontrado.');
  }

  return NextResponse.json({ data: product }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);

  const { id } = await context!.params;

  const existing = await db.orm.public.Product.where({ id }).first();
  if (!existing) {
    throw new NotFoundError('Produto não encontrado.');
  }

  const body = await req.json();
  const parsed = updateProductSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
  }

  const updated = await db.orm.public.Product.where({ id }).update({
    ...parsed.data,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: updated }, { status: 200 });
});

export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);

  const { id } = await context!.params;

  const existing = await db.orm.public.Product.where({ id }).first();
  if (!existing) {
    throw new NotFoundError('Produto não encontrado.');
  }

  await db.orm.public.Product.where({ id }).delete();

  return NextResponse.json({ success: true }, { status: 200 });
});
