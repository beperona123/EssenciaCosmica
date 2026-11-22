/**
 * @jest-environment node
 *
 * `fix-api-abuse-limits` (SEC-A12): a JSON body over the cap is refused before any route parses it,
 * whether the size is declared or only found while the body streams in.
 */
import { MAX_JSON_BODY_BYTES } from '@/lib/constants/api-limits';
import { RequestTooLargeError } from './errors';
import { assertBodyWithinCap } from './requestBodyCap';

/** `jest.setup.ts` stubs the global `Request`; this double has the parts `assertBodyWithinCap` uses. */
class FakeRequest {
  constructor(
    readonly method: string,
    private readonly headerMap: Record<string, string>,
    private readonly makeBody: (() => ReadableStream<Uint8Array>) | null,
  ) {}
  readonly headers = { get: (name: string) => this.headerMap[name.toLowerCase()] ?? null };
  get body() {
    return this.makeBody?.() ?? null;
  }
  clone() {
    return new FakeRequest(this.method, this.headerMap, this.makeBody);
  }
}

function chunkedBody(totalBytes: number, chunkBytes = 16 * 1024): () => ReadableStream<Uint8Array> {
  return () => {
    let sent = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= totalBytes) {
          controller.close();
          return;
        }
        const size = Math.min(chunkBytes, totalBytes - sent);
        sent += size;
        controller.enqueue(new Uint8Array(size).fill(97));
      },
    });
  };
}

function request(init: { method?: string; headers?: Record<string, string>; bytes?: number }) {
  return new FakeRequest(
    init.method ?? 'POST',
    init.headers ?? {},
    init.bytes === undefined ? null : chunkedBody(init.bytes),
  ) as unknown as Request;
}

describe('assertBodyWithinCap', () => {
  const JSON_HEADERS = { 'content-type': 'application/json' };

  it('lets a small JSON body through', async () => {
    const req = request({ headers: { ...JSON_HEADERS, 'content-length': '2' }, bytes: 2 });
    await expect(assertBodyWithinCap(req)).resolves.toBeUndefined();
  });

  it('refuses a declared Content-Length over the cap without reading the body', async () => {
    // No body at all: only the header can make this refuse.
    const req = request({ headers: { ...JSON_HEADERS, 'content-length': String(MAX_JSON_BODY_BYTES + 1) } });
    await expect(assertBodyWithinCap(req)).rejects.toBeInstanceOf(RequestTooLargeError);
  });

  it('refuses a streamed body that passes the cap while it is read (no Content-Length)', async () => {
    const req = request({ headers: JSON_HEADERS, bytes: 2 * 1024 * 1024 });
    await expect(assertBodyWithinCap(req)).rejects.toBeInstanceOf(RequestTooLargeError);
  });

  it('refuses a body whose Content-Length lies about a larger stream', async () => {
    const req = request({ headers: { ...JSON_HEADERS, 'content-length': '10' }, bytes: MAX_JSON_BODY_BYTES + 1 });
    await expect(assertBodyWithinCap(req)).rejects.toBeInstanceOf(RequestTooLargeError);
  });

  it('lets a streamed body exactly at the cap through', async () => {
    const req = request({ headers: JSON_HEADERS, bytes: MAX_JSON_BODY_BYTES });
    await expect(assertBodyWithinCap(req)).resolves.toBeUndefined();
  });

  it('leaves multipart uploads to their own, larger cap', async () => {
    const req = request({
      headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(5 * 1024 * 1024) },
      bytes: 5 * 1024 * 1024,
    });
    await expect(assertBodyWithinCap(req)).resolves.toBeUndefined();
  });

  it.each(['GET', 'HEAD'])('ignores %s requests', async (method) => {
    const req = request({ method, headers: { 'content-length': String(MAX_JSON_BODY_BYTES * 10) } });
    await expect(assertBodyWithinCap(req)).resolves.toBeUndefined();
  });

  it('accepts a request with no body', async () => {
    await expect(assertBodyWithinCap(request({ method: 'POST' }))).resolves.toBeUndefined();
  });

  it('answers with 413 and pt-BR copy', () => {
    const error = new RequestTooLargeError();
    expect(error.statusCode).toBe(413);
    expect(error.userMessage).toMatch(/grande demais/i);
  });
});
