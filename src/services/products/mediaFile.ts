import crypto from 'crypto';
import { ValidationError } from '@/lib/errors';
import { err, ok, type Result } from '@/lib/result';
import { MEDIA_MAX_BYTES, MEDIA_UPLOAD_TYPES, type MediaExt } from '@/features/admin/schemas/productMedia.schema';

/**
 * Upload validation and naming (`admin-product-media` "Admin uploads validated image
 * files"): the type comes from the bytes (design D4), the key from the content hash (D1).
 */

export interface DetectedImage {
  ext: MediaExt;
  contentType: (typeof MEDIA_UPLOAD_TYPES)[MediaExt];
}

function startsWith(bytes: Buffer, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, i) => bytes[offset + i] === byte);
}

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** The image type from its magic bytes, or `null` for anything else (SVG and HTML included). */
export function detectImageType(bytes: Buffer): DetectedImage | null {
  let ext: MediaExt | null = null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) ext = 'jpg';
  else if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ext = 'png';
  else if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) ext = 'gif';
  else if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) ext = 'webp';
  return ext ? { ext, contentType: MEDIA_UPLOAD_TYPES[ext] } : null;
}

const EXTENSION_ALIASES: Record<string, MediaExt> = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };

function extensionOf(fileName: string): MediaExt | null {
  const match = /\.([a-z0-9]+)$/i.exec(fileName);
  return match ? (EXTENSION_ALIASES[match[1].toLowerCase()] ?? null) : null;
}

const REJECTED = 'Arquivo inválido: envie uma imagem JPEG, PNG, WebP ou GIF.';

/** Accepts only an allowed image of at most 8 MB whose declared type and extension match its content. */
export function validateImageFile(input: {
  bytes: Buffer;
  fileName: string;
  declaredType: string;
}): Result<DetectedImage, ValidationError> {
  if (input.bytes.length > MEDIA_MAX_BYTES) {
    return err(new ValidationError('Arquivo muito grande: o limite é 8 MB.'));
  }
  const detected = detectImageType(input.bytes);
  if (!detected) return err(new ValidationError(REJECTED));
  if (input.declaredType.toLowerCase() !== detected.contentType || extensionOf(input.fileName) !== detected.ext) {
    return err(new ValidationError('O tipo ou a extensão do arquivo não corresponde ao conteúdo.'));
  }
  return ok(detected);
}

/** `media/<sha256>.<ext>`: identical files share a key, different content never does. */
export function mediaKeyFor(bytes: Buffer, ext: MediaExt): string {
  return `media/${crypto.createHash('sha256').update(bytes).digest('hex')}.${ext}`;
}

/** The site-relative URL a key is served at (design D2/D3). */
export function mediaUrlFor(key: string): string {
  return `/${key}`;
}
