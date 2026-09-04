import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import crypto from 'crypto';

const createPromotionSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  code: z.string().nullable().optional(),
  isAutomatic: z.boolean().default(false),
  discountType: z.enum(['PERCENTAGE', 'FIXED']),
  value: z.number().positive('Valor deve ser positivo'),
  targetType: z.enum(['CART_TOTAL', 'SPECIFIC_PRODUCT']),
  targetProductId: z.string().uuid().nullable().optional(),
  minimumSubtotal: z.number().positive().nullable().optional(),
  minimumQuantity: z.number().int().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  usageLimitPerUser: z.number().int().positive().nullable().optional(),
  stackable: z.boolean().default(true),
  isActive: z.boolean().default(true),
  expirationDate: z.string().datetime().nullable().optional(),
});

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const isActive = searchParams.get('isActive');
  const isAutomatic = searchParams.get('isAutomatic');

  const all = await db.orm.public.Promotion.orderBy((p) => p.createdAt.desc()).all();

  let filtered = all;
  if (isActive !== null) filtered = filtered.filter((p) => p.isActive === (isActive === 'true'));
  if (isAutomatic !== null) filtered = filtered.filter((p) => p.isAutomatic === (isAutomatic === 'true'));

  const total = filtered.length;
  const data = filtered.slice((page - 1) * limit, page * limit);

  return NextResponse.json({ data, total, page, limit }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = createPromotionSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const { isAutomatic, code, targetType, targetProductId } = parsed.data;

  if (!isAutomatic && !code) {
    throw new ValidationError('Código é obrigatório para promoções com código.');
  }
  if (targetType === 'SPECIFIC_PRODUCT' && !targetProductId) {
    throw new ValidationError('Produto alvo é obrigatório para promoções de produto específico.');
  }

  const promotion = await db.orm.public.Promotion.create({
    id: crypto.randomUUID(),
    ...parsed.data,
    code: isAutomatic ? null : (parsed.data.code ?? null),
    targetProductId: parsed.data.targetProductId ?? null,
    minimumSubtotal: parsed.data.minimumSubtotal ?? null,
    minimumQuantity: parsed.data.minimumQuantity ?? null,
    usageLimit: parsed.data.usageLimit ?? null,
    usageLimitPerUser: parsed.data.usageLimitPerUser ?? null,
    stackable: parsed.data.stackable,
    expirationDate: parsed.data.expirationDate ? new Date(parsed.data.expirationDate) : null,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: promotion }, { status: 201 });
});
