import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { manualNfeUploadSchema } from '@/features/admin/schemas/manual-nfe.schema';
import { FiscalService } from '@/services/fiscal/fiscal.service';

function fileField(form: FormData, name: string): File | undefined {
  const value = form.get(name);
  if (!(value instanceof File) || (value.size === 0 && value.name === '')) return undefined;
  return value;
}

// Preserva os bytes exatos do XML recebido porque a assinatura digital cobre esses bytes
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

// Anexa NF-e externa (source MANUAL); danfeChaveFound: false apenas sinaliza ao admin conferir o PDF
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const { fiscalDocument, danfeChaveFound } = await FiscalService.attachManualNfe(id, await readUpload(req));
  return NextResponse.json({ data: fiscalDocument, danfeChaveFound }, { status: 201 });
});

// Substitui a NF-e manual antes do despacho; retorna previousChave quando a chave muda para o admin cancelar no emissor
export const PUT = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const { fiscalDocument, danfeChaveFound, previousChave } = await FiscalService.replaceManualNfe(id, await readUpload(req));
  return NextResponse.json({ data: fiscalDocument, danfeChaveFound, previousChave }, { status: 200 });
});
