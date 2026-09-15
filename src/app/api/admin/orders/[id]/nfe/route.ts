import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { FiscalService } from '@/services/fiscal/fiscal.service';

const cancelSchema = z.object({
  justificativa: z
    .string()
    .min(15, 'Justificativa deve ter ao menos 15 caracteres')
    .max(255, 'Justificativa deve ter no máximo 255 caracteres'),
});

/** Re-emits the order's NF-e (fresh `FiscalDocument`, old one superseded) — refused (409) when one is already `AUTHORIZED`. */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const fiscalDocument = await FiscalService.emitForOrder(id);
  return NextResponse.json({ data: fiscalDocument }, { status: 200 });
});

/** Cancels the order's authorized NF-e via the provider, given an operator justificativa. */
export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const body = await req.json();
  const parsed = cancelSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Justificativa inválida');

  const fiscalDocument = await FiscalService.cancelForOrder(id, parsed.data.justificativa);
  return NextResponse.json({ data: fiscalDocument }, { status: 200 });
});
