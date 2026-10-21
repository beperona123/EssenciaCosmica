import { z } from 'zod';

/**
 * Product media inputs — shared by the admin media routes and the admin UI.
 *
 * Contract: `openspec/specs/admin-product-media/spec.md`.
 */

export const MEDIA_TYPES = ['CATALOG_PHOTO', 'CATALOG_GIF', 'CAROUSEL_PHOTO'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** Largest accepted upload (spec "An oversized file is rejected"). */
export const MEDIA_MAX_BYTES = 8 * 1024 * 1024;

/** Image types accepted for upload, by extension; the content decides (design D4). */
export const MEDIA_UPLOAD_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
} as const;
export type MediaExt = keyof typeof MEDIA_UPLOAD_TYPES;

/** An uploaded file's site-relative URL: `/media/<sha256>.<ext>` (design D1). */
export const UPLOADED_MEDIA_PATH = /^\/media\/[0-9a-f]{64}\.(jpg|png|webp|gif)$/;

/** Design D7: an absolute http(s) URL, or an uploaded file's `/media/<sha256>.<ext>` path. */
export const productMediaUrlSchema = z.union(
  [z.url({ protocol: /^https?$/ }), z.string().regex(UPLOADED_MEDIA_PATH)],
  { error: 'URL inválida' },
);

const mediaTypeSchema = z.enum(MEDIA_TYPES);

export const createMediaSchema = z.object({
  url: productMediaUrlSchema,
  mediaType: mediaTypeSchema,
  displayOrder: z.number().int().min(1).default(1),
});

export const updateMediaSchema = z.object({
  url: productMediaUrlSchema.optional(),
  mediaType: mediaTypeSchema.optional(),
  displayOrder: z.number().int().min(1).optional(),
});

/** The text fields sent next to the file in the multipart upload. */
export const uploadMediaFieldsSchema = z.object({
  mediaType: mediaTypeSchema,
  displayOrder: z.coerce.number().int().min(1).default(1),
});
