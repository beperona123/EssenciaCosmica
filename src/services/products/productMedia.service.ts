import crypto from 'crypto';
import { db } from '@/prisma/db';
import { err, ok } from '@/lib/result';
import { NotFoundError } from '@/lib/errors';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { S3Service } from '@/services/storage/s3.service';
import type { MediaType } from '@/features/admin/schemas/productMedia.schema';
import { mediaKeyFor, mediaUrlFor, validateImageFile } from './mediaFile';

/**
 * Admin product media upload (`admin-product-media` "Admin uploads validated image
 * files"): validates the file by content, writes it to the media bucket under its
 * content hash, then links a `/media/<sha256>.<ext>` entry to the product. Nothing is
 * written for a missing product or a rejected file. The same file twice reuses the key,
 * so a double submit only adds a second entry with the same URL. The storefront's
 * catalog cache is invalidated for the product once the entry exists.
 */
export async function uploadProductMedia(
  productId: string,
  input: { bytes: Buffer; fileName: string; declaredType: string; mediaType: MediaType; displayOrder: number },
) {
  const product = await db.orm.public.Product.where({ id: productId }).first();
  if (!product) return err(new NotFoundError('Produto não encontrado.'));

  const file = validateImageFile(input);
  if (!file.ok) return file;

  const key = mediaKeyFor(input.bytes, file.value.ext);
  await S3Service.putMediaObject(key, input.bytes, file.value.contentType);

  const media = await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url: mediaUrlFor(key),
    mediaType: input.mediaType,
    displayOrder: input.displayOrder,
  });
  await invalidateCatalog(productId);
  return ok(media);
}
