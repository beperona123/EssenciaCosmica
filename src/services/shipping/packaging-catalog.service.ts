import crypto from 'crypto';
import { db } from '@/prisma/db';

/**
 * Unmistakable placeholder box name — an admin replaces it via
 * `/admin/packaging`, which clears `isPlaceholder` on the first successful
 * edit (see `PATCH /api/admin/packaging/[id]`).
 */
export const PLACEHOLDER_PACKAGING_OPTION_NAME = '[PLACEHOLDER] Caixa Padrão — substituir em /admin/packaging';

/**
 * Returns the active packaging catalog, seeding one placeholder box the
 * first time the entire table is empty (a fresh install — see
 * packaging-catalog spec "The catalog is never empty"). A catalog whose
 * rows have all been deliberately deactivated by an admin is left empty on
 * purpose and is never re-seeded.
 */
export async function getActivePackagingOptions() {
  const activeBoxes = await db.orm.public.PackagingOption.where({ isActive: true }).all();
  if (activeBoxes.length > 0) return activeBoxes;

  const anyRow = await db.orm.public.PackagingOption.all();
  if (anyRow.length > 0) return [];

  const seeded = await db.orm.public.PackagingOption.create({
    id: crypto.randomUUID(),
    name: PLACEHOLDER_PACKAGING_OPTION_NAME,
    innerHeightMm: 150,
    innerWidthMm: 200,
    innerLengthMm: 300,
    maxWeightGrams: 10000,
    emptyWeightGrams: 300,
    isActive: true,
    isPlaceholder: true,
    sortOrder: 0,
    updatedAt: new Date(),
  });
  return [seeded];
}
