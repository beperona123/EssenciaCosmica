import { MAX_JSON_BODY_BYTES } from '@/lib/constants/api-limits';
import { RequestTooLargeError } from './errors';

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Refuses a JSON request body over `MAX_JSON_BODY_BYTES` before any route parses it
 * (`fix-api-abuse-limits`): a declared `Content-Length` over the cap is refused without reading, and a
 * body that streams past it (chunked, or a lying header) is cut off the same way. A body within the cap is
 * left readable by the route: it is read from a clone, so the original stream is untouched.
 *
 * Multipart requests are skipped: the one upload route enforces its own, larger cap (`readCappedFormData`).
 * Bodiless methods are skipped.
 */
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
      // Not awaited: cancelling one branch of a `clone()` tee settles only once the route's branch is
      // cancelled too, and the route never runs.
      void reader.cancel().catch(() => {});
      throw new RequestTooLargeError();
    }
  }
}
