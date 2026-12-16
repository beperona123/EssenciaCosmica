import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';

const querySchema = z.object({
  kind: z.enum(['message', 'exception']).default('exception'),
});

// Endpoint de verificação do Sentry em staging/produção; eventos carregam check:true para excluir de alertas reais
export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const parsed = querySchema.safeParse({
    kind: req.nextUrl.searchParams.get('kind') ?? undefined,
  });
  if (!parsed.success) {
    throw new ValidationError("O parâmetro 'kind' deve ser 'message' ou 'exception'.");
  }

  const { kind } = parsed.data;
  const reported = Sentry.getClient() !== undefined;
  const tags = { check: 'true', surface: 'admin-check' };

  const rawEventId =
    kind === 'message'
      ? Sentry.captureMessage('Sentry server verification check', { level: 'info', tags })
      : Sentry.captureException(new Error('Sentry server verification check'), { tags });

  return NextResponse.json(
    {
      data: {
        ok: true,
        kind,
        reported,
        eventId: rawEventId ?? null,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
    },
  );
});
