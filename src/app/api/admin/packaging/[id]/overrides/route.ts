import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import crypto from 'crypto';

const createOverrideSchema = z.object({
  productId: z.string().uuid('productId inválido'),
  fits: z.boolean(),
  maxQuantity: z.number().int().positive().nullable().optional(),
});

/** Creates a per-product fit override for one packaging option. */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id: packagingOptionId } = await context!.params;

  const box = await db.orm.public.PackagingOption.where({ id: packagingOptionId }).first();
  if (!box) throw new NotFoundError('Embalagem não encontrada.');

  const body = await req.json();
  const parsed = createOverrideSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const product = await db.orm.public.Product.where({ id: parsed.data.productId }).first();
  if (!product) throw new NotFoundError('Produto não encontrado.');

  const existing = await db.orm.public.PackagingOptionProduct
    .where({ packagingOptionId, productId: parsed.data.productId })
    .first();
  if (existing) {
    throw new ConflictError('Já existe uma exceção para esta embalagem e produto.', 'PACKAGING_OVERRIDE_TAKEN');
  }

  const created = await db.orm.public.PackagingOptionProduct.create({
    id: crypto.randomUUID(),
    packagingOptionId,
    productId: parsed.data.productId,
    fits: parsed.data.fits,
    maxQuantity: parsed.data.maxQuantity ?? null,
  });

  return NextResponse.json({ data: created }, { status: 201 });
});
