import { ValidationError } from './errors';

// Lê multipart sem bufferizar acima de maxBytes, barrando tanto content-length declarado quanto stream excedente
export async function readCappedFormData(req: Request, maxBytes: number, tooLargeMessage: string): Promise<FormData> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new ValidationError(tooLargeMessage);
  if (!req.body) throw new ValidationError('Envie o arquivo como multipart/form-data.');

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new ValidationError(tooLargeMessage);
    }
    chunks.push(value);
  }

  const body = new Response(Buffer.concat(chunks), {
    headers: { 'content-type': req.headers.get('content-type') ?? '' },
  });
  return body.formData().catch(() => {
    throw new ValidationError('Envie o arquivo como multipart/form-data.');
  });
}
