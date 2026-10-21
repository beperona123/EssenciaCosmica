import { ValidationError } from '@/lib/errors';
import { readCappedFormData } from '@/lib/cappedFormData';

/**
 * product-media-cdn D4: an upload body is never buffered past its cap. Here, not in the
 * unit suite: it needs the real fetch `Request`/`Response`, which `jest.setup.ts` stubs.
 */

const TOO_LARGE = 'Arquivo muito grande: o limite é 8 MB.';

function multipart(size: number): Request {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(size)], 'a.jpg', { type: 'image/jpeg' }));
  form.append('mediaType', 'CATALOG_PHOTO');
  return new Request('http://localhost/upload', { method: 'POST', body: form });
}

describe('readCappedFormData', () => {
  it('parses a body within the cap', async () => {
    const form = await readCappedFormData(multipart(1000), 4096, TOO_LARGE);
    expect(form.get('mediaType')).toBe('CATALOG_PHOTO');
    expect((form.get('file') as File).size).toBe(1000);
  });

  it('rejects a body that streams past the cap, without a content-length', async () => {
    await expect(readCappedFormData(multipart(10_000), 4096, TOO_LARGE)).rejects.toThrow(
      new ValidationError(TOO_LARGE),
    );
  });

  it('rejects a declared content-length over the cap before reading', async () => {
    const req = new Request('http://localhost/upload', {
      method: 'POST',
      headers: { 'content-length': '999999', 'content-type': 'multipart/form-data; boundary=x' },
      body: 'tiny',
    });
    await expect(readCappedFormData(req, 4096, TOO_LARGE)).rejects.toThrow(TOO_LARGE);
  });

  it('rejects a body that is not multipart with a ValidationError', async () => {
    const req = new Request('http://localhost/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    await expect(readCappedFormData(req, 4096, TOO_LARGE)).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects a request without a body', async () => {
    await expect(readCappedFormData(new Request('http://localhost/upload', { method: 'POST' }), 4096, TOO_LARGE)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});
