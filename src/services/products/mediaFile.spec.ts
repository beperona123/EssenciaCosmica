import crypto from 'crypto';
import { ValidationError } from '@/lib/errors';
import { MEDIA_MAX_BYTES } from '@/features/admin/schemas/productMedia.schema';
import { detectImageType, mediaKeyFor, mediaUrlFor, validateImageFile } from './mediaFile';

/**
 * `admin-product-media` "Admin uploads validated image files": the type comes from the
 * bytes (design D4), the key from the content hash (D1).
 */

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const GIF89 = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00', 'latin1');
const GIF87 = Buffer.from('GIF87a\x01\x00\x01\x00\x00\x00\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const SVG = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = Buffer.from('<!doctype html><html><body><script>alert(1)</script></body></html>');
const TEXT = Buffer.from('just some text pretending to be a photo');

describe('detectImageType', () => {
  it.each([
    ['JPEG', JPEG, { ext: 'jpg', contentType: 'image/jpeg' }],
    ['PNG', PNG, { ext: 'png', contentType: 'image/png' }],
    ['GIF89a', GIF89, { ext: 'gif', contentType: 'image/gif' }],
    ['GIF87a', GIF87, { ext: 'gif', contentType: 'image/gif' }],
    ['WebP', WEBP, { ext: 'webp', contentType: 'image/webp' }],
  ])('recognises %s from its signature', (_name, bytes, expected) => {
    expect(detectImageType(bytes)).toEqual(expected);
  });

  it.each([
    ['SVG', SVG],
    ['HTML', HTML],
    ['plain text', TEXT],
    ['an empty file', Buffer.alloc(0)],
    ['a RIFF file that is not WebP', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')])],
    ['a truncated PNG signature', PNG.subarray(0, 4)],
  ])('returns null for %s', (_name, bytes) => {
    expect(detectImageType(bytes)).toBeNull();
  });
});

describe('validateImageFile', () => {
  it.each([
    ['photo.jpg', 'image/jpeg', JPEG, 'jpg'],
    ['PHOTO.JPEG', 'image/jpeg', JPEG, 'jpg'],
    ['icon.png', 'image/png', PNG, 'png'],
    ['loop.gif', 'image/gif', GIF89, 'gif'],
    ['still.webp', 'image/webp', WEBP, 'webp'],
  ])('accepts %s declared as %s', (fileName, declaredType, bytes, ext) => {
    const result = validateImageFile({ bytes, fileName, declaredType });
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ ext }) });
  });

  it.each([
    ['an SVG declared as SVG', { bytes: SVG, fileName: 'logo.svg', declaredType: 'image/svg+xml' }],
    ['an SVG renamed to .png', { bytes: SVG, fileName: 'logo.png', declaredType: 'image/png' }],
    ['HTML renamed to .jpg', { bytes: HTML, fileName: 'page.jpg', declaredType: 'image/jpeg' }],
    ['a renamed text file', { bytes: TEXT, fileName: 'notes.gif', declaredType: 'image/gif' }],
    ['a PNG declared as JPEG', { bytes: PNG, fileName: 'photo.jpg', declaredType: 'image/jpeg' }],
    ['a PNG with a .jpg extension', { bytes: PNG, fileName: 'photo.jpg', declaredType: 'image/png' }],
    ['a JPEG without an extension', { bytes: JPEG, fileName: 'photo', declaredType: 'image/jpeg' }],
    ['a JPEG declared as octet-stream', { bytes: JPEG, fileName: 'photo.jpg', declaredType: 'application/octet-stream' }],
    ['an empty file', { bytes: Buffer.alloc(0), fileName: 'empty.png', declaredType: 'image/png' }],
  ])('rejects %s with a ValidationError', (_name, input) => {
    const result = validateImageFile(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ValidationError);
  });

  it('rejects an allowed image larger than 8 MB', () => {
    const bytes = Buffer.concat([JPEG, Buffer.alloc(MEDIA_MAX_BYTES)]);
    const result = validateImageFile({ bytes, fileName: 'big.jpg', declaredType: 'image/jpeg' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(/8 MB/);
  });

  it('accepts an image of exactly 8 MB', () => {
    const bytes = Buffer.concat([JPEG, Buffer.alloc(MEDIA_MAX_BYTES - JPEG.length)]);
    expect(validateImageFile({ bytes, fileName: 'max.jpg', declaredType: 'image/jpeg' }).ok).toBe(true);
  });
});

describe('content-hashed key naming', () => {
  const sha = crypto.createHash('sha256').update(JPEG).digest('hex');

  it('derives media/<sha256>.<ext> from the content', () => {
    expect(mediaKeyFor(JPEG, 'jpg')).toBe(`media/${sha}.jpg`);
  });

  it('gives the same file the same key, and different content a different key', () => {
    expect(mediaKeyFor(Buffer.from(JPEG), 'jpg')).toBe(mediaKeyFor(JPEG, 'jpg'));
    expect(mediaKeyFor(Buffer.concat([JPEG, Buffer.from([1])]), 'jpg')).not.toBe(mediaKeyFor(JPEG, 'jpg'));
  });

  it('maps a key to its site-relative URL', () => {
    expect(mediaUrlFor(`media/${sha}.jpg`)).toBe(`/media/${sha}.jpg`);
  });
});
