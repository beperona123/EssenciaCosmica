import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { manualNfeUploadSchema } from '@/features/admin/schemas/manual-nfe.schema';
import { FiscalService } from '@/services/fiscal/fiscal.service';

/** A form field as a File, or `undefined` when absent or an empty file input. */
function fileField(form: FormData, name: string): File | undefined {
  const value = form.get(name);
  if (!(value instanceof File) || (value.size === 0 && value.name === '')) return undefined;
  return value;
}

/**
 * Attaches an NF-e issued outside the system (`manual-fulfilment` D2/D3):
 * multipart `xml` (required, the authorized nfeProc) and `danfe` (optional
 * PDF). Records an `AUTHORIZED` document with source `MANUAL`.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const form = await req.formData().catch(() => {
    throw new ValidationError('Envie o XML da NF-e como arquivo (multipart/form-data).');
  });
  const parsed = manualNfeUploadSchema.safeParse({ xml: fileField(form, 'xml'), danfe: fileField(form, 'danfe') });
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Arquivos inválidos.');

  const danfePdf = parsed.data.danfe ? Buffer.from(await parsed.data.danfe.arrayBuffer()) : null;
  const fiscalDocument = await FiscalService.attachManualNfe(id, {
    xml: await parsed.data.xml.text(),
    danfePdf,
  });
  return NextResponse.json({ data: fiscalDocument }, { status: 201 });
});
