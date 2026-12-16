import { MAX_JSON_BODY_BYTES } from '@/lib/constants/api-limits';
import { RequestTooLargeError } from './errors';

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Barra corpos JSON acima do teto lendo de req.clone() para preservar o stream da rota; pula multipart (tem limite próprio)
export async function assertBodyWithinCap(req: Request, maxBytes: number = MAX_JSON_BODY_BYTES): Promise<void> {
  if (!METHODS_WITH_BODY.has(req.method)) return;
  if ((req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/')) return;

  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RequestTooLargeError();
  if (!req.body) return;

  const reader = req.clone().body?.getReader();
  if (!reader) return;
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    total += value.byteLength;
    if (total > maxBytes) {
      // Sem await porque cancelar um ramo do clone() só resolve quando o outro ramo também cancela
      void reader.cancel().catch(() => {});
      throw new RequestTooLargeError();
    }
  }
}
