import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';

const updatePromotionSchema = z.object({
  name: z.string().min(1).optional(),
  code: z.string().nullable().optional(),
  isAutomatic: z.boolean().optional(),
  discountType: z.enum(['PERCENTAGE', 'FIXED']).optional(),
  value: z.number().positive().optional(),
  targetType: z.enum(['CART_TOTAL', 'SPECIFIC_PRODUCT']).optional(),
  targetProductId: z.string().uuid().nullable().optional(),
  minimumSubtotal: z.number().positive().nullable().optional(),
  minimumQuantity: z.number().int().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  usageLimitPerUser: z.number().int().positive().nullable().optional(),
  stackable: z.boolean().optional(),
  isActive: z.boolean().optional(),
  expirationDate: z.string().datetime().nullable().optional(),
});

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const promotion = await db.orm.public.Promotion.where({ id }).first();
  if (!promotion) throw new NotFoundError('Promoção não encontrada.');

  return NextResponse.json({ data: promotion }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Promotion.where({ id }).first();
  if (!existing) throw new NotFoundError('Promoção não encontrada.');

  const body = await req.json();
  const parsed = updatePromotionSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  if (parsed.data.code && parsed.data.code !== existing.code) {
    const conflict = await db.orm.public.Promotion.where({ code: parsed.data.code }).first();
    if (conflict && conflict.id !== id) {
      throw new ConflictError('Já existe uma promoção com este código.', 'PROMOTION_CODE_TAKEN');
    }
  }

  const updated = await db.orm.public.Promotion.where({ id }).update({
    ...parsed.data,
    expirationDate: parsed.data.expirationDate !== undefined
      ? (parsed.data.expirationDate ? new Date(parsed.data.expirationDate) : null)
      : undefined,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: updated }, { status: 200 });
});

export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Promotion.where({ id }).first();
  if (!existing) throw new NotFoundError('Promoção não encontrada.');

  await db.orm.public.Promotion.where({ id }).delete();
  return NextResponse.json({ success: true }, { status: 200 });
});
