import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { FiscalService } from '@/services/fiscal/fiscal.service';

const querySchema = z.object({
  type: z.enum(['xml', 'danfe']),
  documentId: z.string().trim().min(1).optional(),
});

/**
 * Streams a decrypted NF-e XML or DANFE PDF to an authenticated admin
 * (`fiscal-docs-envelope-encryption`), never issuing a presigned storage URL.
 */
export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const parsed = querySchema.safeParse({
    type: req.nextUrl.searchParams.get('type') ?? undefined,
    documentId: req.nextUrl.searchParams.get('documentId') ?? undefined,
  });
  if (!parsed.success) {
    throw new ValidationError('Tipo de arquivo fiscal inválido. Informe "xml" ou "danfe".');
  }

  const file = await FiscalService.getAdminFileDownload(id, parsed.data.type, parsed.data.documentId);
  return new NextResponse(new Uint8Array(file.body), {
    status: 200,
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': `inline; filename="${file.filename}"`,
      'Cache-Control': 'private, no-store',
    },
  });
});
