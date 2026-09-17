import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { nfeStatusSchema } from '@/lib/constants/nfe-status';
import { S3Service } from '@/services/storage/s3.service';
import { FiscalSearchService } from '@/services/fiscal/fiscal-search.service';

const searchQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    orderId: z.string().trim().min(1).optional(),
    customer: z.string().trim().min(1).optional(),
    numero: z.string().trim().min(1).optional(),
    chave: z.string().trim().min(1).optional(),
    status: nfeStatusSchema.optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
  })
  .refine((v) => !v.dateFrom || !v.dateTo || v.dateFrom <= v.dateTo, {
    message: '"dateFrom" deve ser anterior ou igual a "dateTo".',
    path: ['dateTo'],
  });

/** Signed URL for a stored object, or `null` when there's nothing to sign or signing fails. Mirrors `orders/[id]/route.ts`'s `safeSignedUrl`. */
async function safeSignedUrl(key: string | null | undefined, fallback: string | null | undefined): Promise<string | null> {
  if (!key) return fallback ?? null;
  try {
    return await S3Service.getSignedUrl(key);
  } catch {
    return fallback ?? null;
  }
}

/**
 * Standalone fiscal-document search — see
 * `openspec/changes/admin-nfe/specs/admin-nfe/spec.md`. Query building lives
 * in `FiscalSearchService`, per `admin-data-access`.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const parsed = searchQuerySchema.safeParse({
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
    orderId: searchParams.get('orderId') ?? undefined,
    customer: searchParams.get('customer') ?? undefined,
    numero: searchParams.get('numero') ?? undefined,
    chave: searchParams.get('chave') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
  });
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros de busca inválidos.');
  }

  const { data: rows, total, page, limit } = await FiscalSearchService.search(parsed.data);

  const data = await Promise.all(
    rows.map(async (row) => ({
      ...row,
      xmlUrl: await safeSignedUrl(row.xmlS3Key, row.xmlUrl),
      danfeUrl: await safeSignedUrl(row.danfeS3Key, row.danfeUrl),
    })),
  );

  return NextResponse.json({ data, total, page, limit }, { status: 200 });
});
