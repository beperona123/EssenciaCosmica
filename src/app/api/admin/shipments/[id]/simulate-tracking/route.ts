import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { AuthorizationError, ValidationError } from '@/lib/errors';
import { isSandboxTier } from '@/lib/env';
import { SandboxTrackingService } from '@/services/shipping/sandboxTracking.service';

const idSchema = z.uuid();

// Apenas sandbox (recusado em produção): envia eventos assinados posted e delivered ao próprio webhook SuperFrete
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  if (!isSandboxTier()) {
    throw new AuthorizationError('Simulação de rastreio indisponível em produção.');
  }
  await requireAdmin(req);

  const parsed = idSchema.safeParse((await context!.params).id);
  if (!parsed.success) throw new ValidationError('Envio inválido.');

  const result = await SandboxTrackingService.simulate(parsed.data);
  return NextResponse.json({ data: result }, { status: result.alreadyDelivered ? 200 : 202 });
});
