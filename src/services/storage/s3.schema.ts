import { z } from 'zod';

/**
 * The response contract S3 results must satisfy at this client's boundary —
 * shared by the real client and `MOCK_S3` (`environment-tiers` D5).
 * `ArrayBuffer.isView` rather than `instanceof Uint8Array`, which fails for a
 * `Buffer` created in another realm (e.g. under jsdom).
 */
export const objectBodySchema = z.custom<Uint8Array>((value) => ArrayBuffer.isView(value), 'corpo do objeto ausente');

export const signedUrlSchema = z.url();
