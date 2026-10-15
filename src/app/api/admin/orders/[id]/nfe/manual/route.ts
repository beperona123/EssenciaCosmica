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
 * The validated `xml` + `danfe` multipart body, read into memory as the
 * uploaded bytes: the XML is stored exactly as received, since its signature
 * covers those bytes.
 */
async function readUpload(req: NextRequest): Promise<{ xml: Buffer; danfePdf: Buffer }> {
  const form = await req.formData().catch(() => {
    throw new ValidationError('Envie o XML e o DANFE da NF-e como arquivos (multipart/form-data).');
  });
  const parsed = manualNfeUploadSchema.safeParse({ xml: fileField(form, 'xml'), danfe: fileField(form, 'danfe') });
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Arquivos inválidos.');
  return {
    xml: Buffer.from(await parsed.data.xml.arrayBuffer()),
    danfePdf: Buffer.from(await parsed.data.danfe.arrayBuffer()),
  };
}

/**
 * Attaches an NF-e issued outside the system (`manual-fulfilment` D2/D3):
 * multipart `xml` (the authorized nfeProc) and `danfe` (its PDF). Records an
 * `AUTHORIZED` document with source `MANUAL`. `danfeChaveFound: false` means
 * the chave couldn't be read in the PDF; the admin is asked to check it.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const { fiscalDocument, danfeChaveFound } = await FiscalService.attachManualNfe(id, await readUpload(req));
  return NextResponse.json({ data: fiscalDocument, danfeChaveFound }, { status: 201 });
});

/**
 * "Substituir NF-e" (`manual-fulfilment` D3b): replaces the order's manual
 * NF-e before dispatch, same body as `POST`. `previousChave` is set when the
 * new XML is another NF-e — the admin must cancel that one in the emitter.
 */
export const PUT = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const { fiscalDocument, danfeChaveFound, previousChave } = await FiscalService.replaceManualNfe(id, await readUpload(req));
  return NextResponse.json({ data: fiscalDocument, danfeChaveFound, previousChave }, { status: 200 });
});
