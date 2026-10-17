import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

const updateMediaSchema = z.object({
  url: z.string().url().optional(),
  mediaType: z.enum(['CATALOG_PHOTO', 'CATALOG_GIF', 'CAROUSEL_PHOTO']).optional(),
  displayOrder: z.number().int().min(1).optional(),
});

export const PATCH = apiHandler(
  async (req: NextRequest, context?: { params: Promise<{ id: string; mediaId: string }> }) => {
    await requireAdmin(req);
    const { id: productId, mediaId } = await context!.params;

    // Scope the lookup to the product in the path: a media id that belongs to
    // another product must read as "not found" here, never be patched.
    const existing = await db.orm.public.ProductMedia.where({ id: mediaId, productId }).first();
    if (!existing) throw new NotFoundError('Mídia não encontrada.');

    const body = await req.json();
    const parsed = updateMediaSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

    const updated = await db.orm.public.ProductMedia
      .where({ id: mediaId, productId })
      .update(parsed.data);

    await invalidateCatalog(productId);

    return NextResponse.json({ data: updated }, { status: 200 });
  }
);

export const DELETE = apiHandler(
  async (req: NextRequest, context?: { params: Promise<{ id: string; mediaId: string }> }) => {
    await requireAdmin(req);
    const { id: productId, mediaId } = await context!.params;

    const existing = await db.orm.public.ProductMedia.where({ id: mediaId, productId }).first();
    if (!existing) throw new NotFoundError('Mídia não encontrada.');

    await db.orm.public.ProductMedia.where({ id: mediaId, productId }).delete();

    await invalidateCatalog(productId);

    return NextResponse.json({ success: true }, { status: 200 });
  }
);
