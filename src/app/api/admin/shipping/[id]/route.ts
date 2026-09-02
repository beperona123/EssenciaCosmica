import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';

const updateShippingSchema = z.object({
  price: z.number().nonnegative().optional(),
  isActive: z.boolean().optional(),
});

export const PATCH = apiHandler(
  async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
    await requireAdmin(req);
    const { id } = await context!.params;

    const existing = await db.orm.public.ShippingRule.where({ id }).first();
    if (!existing) throw new NotFoundError('Regra de frete não encontrada.');

    const body = await req.json();
    const parsed = updateShippingSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

    const updatePayload: { isActive?: boolean; price?: string } = {};
    if (parsed.data.isActive !== undefined) updatePayload.isActive = parsed.data.isActive;
    if (parsed.data.price !== undefined) updatePayload.price = parsed.data.price.toFixed(2);

    const updated = await db.orm.public.ShippingRule.where({ id }).update(updatePayload);
    return NextResponse.json({ data: updated }, { status: 200 });
  }
);
