import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { readCappedFormData } from '@/lib/cappedFormData';
import { MEDIA_MAX_BYTES, uploadMediaFieldsSchema } from '@/features/admin/schemas/productMedia.schema';
import { uploadProductMedia } from '@/services/products/productMedia.service';

// Folga para boundaries e campos de texto do multipart além do arquivo
const MULTIPART_ALLOWANCE_BYTES = 64 * 1024;

export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id: productId } = await context!.params;

  const form = await readCappedFormData(
    req,
    MEDIA_MAX_BYTES + MULTIPART_ALLOWANCE_BYTES,
    'Arquivo muito grande: o limite é 8 MB.',
  );
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) throw new ValidationError('Selecione um arquivo de imagem.');
  const fields = uploadMediaFieldsSchema.safeParse({
    mediaType: form.get('mediaType') ?? undefined,
    displayOrder: form.get('displayOrder') ?? undefined,
  });
  if (!fields.success) throw new ValidationError(fields.error.issues[0]?.message ?? 'Dados inválidos');

  const result = await uploadProductMedia(productId, {
    bytes: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredType: file.type,
    ...fields.data,
  });
  if (!result.ok) throw result.error;

  return NextResponse.json({ data: result.value }, { status: 201 });
});
