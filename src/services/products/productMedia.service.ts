import crypto from 'crypto';
import { db } from '@/prisma/db';
import { err, ok } from '@/lib/result';
import { NotFoundError } from '@/lib/errors';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { S3Service } from '@/services/storage/s3.service';
import type { MediaType } from '@/features/admin/schemas/productMedia.schema';
import { mediaKeyFor, mediaUrlFor, validateImageFile } from './mediaFile';

// Valida por conteúdo, grava no bucket sob hash SHA-256 (duplo envio reutiliza a mesma chave) e invalida o cache do catálogo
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
