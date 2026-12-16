import { z } from 'zod';

export const MEDIA_TYPES = ['CATALOG_PHOTO', 'CATALOG_GIF', 'CAROUSEL_PHOTO'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export const MEDIA_MAX_BYTES = 8 * 1024 * 1024;

// Tipos aceitos por extensão; o servidor valida o tipo real pelos magic bytes
export const MEDIA_UPLOAD_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
} as const;
export type MediaExt = keyof typeof MEDIA_UPLOAD_TYPES;

export const UPLOADED_MEDIA_PATH = /^\/media\/[0-9a-f]{64}\.(jpg|png|webp|gif)$/;

// Aceita URL http(s) absoluta ou caminho de mídia enviado (/media/<sha256>.<ext>)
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

export const uploadMediaFieldsSchema = z.object({
  mediaType: mediaTypeSchema,
  displayOrder: z.coerce.number().int().min(1).default(1),
});
