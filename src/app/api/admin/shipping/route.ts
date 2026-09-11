import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { BRAZILIAN_STATES, shippingBulkUpdateSchema } from '@/features/admin/schemas/shipping.schema';
import crypto from 'crypto';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const existing = await db.orm.public.ShippingRule.all();
  const existingMap = Object.fromEntries(existing.map((r) => [r.state, r]));

  // Ensure all 27 states exist in response
  const rules = await Promise.all(
    BRAZILIAN_STATES.map(async (state) => {
      if (existingMap[state]) return existingMap[state];

      // Auto-create missing state with price 0
      return db.orm.public.ShippingRule.create({
        id: crypto.randomUUID(),
        state,
        price: '0.00' as unknown as never,
        isActive: true,
      });
    })
  );

  rules.sort((a, b) => a.state.localeCompare(b.state));

  return NextResponse.json({ data: rules }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = shippingBulkUpdateSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const updated = await Promise.all(
    parsed.data.updates.map(async ({ state, price, isActive }) => {
      const priceStr = price.toFixed(2) as unknown as never;
      const existing = await db.orm.public.ShippingRule.where({ state }).first();
      if (existing) {
        return db.orm.public.ShippingRule.where({ id: existing.id }).update({
          price: priceStr,
          ...(isActive !== undefined ? { isActive } : {}),
        });
      }
      return db.orm.public.ShippingRule.create({
        id: crypto.randomUUID(),
        state,
        price: priceStr,
        isActive: isActive ?? true,
      });
    })
  );

  return NextResponse.json({ data: updated }, { status: 200 });
});
