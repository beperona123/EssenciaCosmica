import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';

// Nome placeholder limpo automaticamente (isPlaceholder = false) na primeira edição em /admin/packaging
export const PLACEHOLDER_PACKAGING_OPTION_NAME = '[PLACEHOLDER] Caixa Padrão — substituir em /admin/packaging';

// Semeia uma caixa placeholder apenas quando a tabela está totalmente vazia (instalação nova); desativação manual nunca ressemeia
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

export interface PackagingOptionUpdateInput {
  name?: string;
  innerHeightMm?: number;
  innerWidthMm?: number;
  innerLengthMm?: number;
  maxWeightGrams?: number;
  emptyWeightGrams?: number;
  isActive?: boolean;
  sortOrder?: number;
}

export async function assertCanDeactivatePackaging(id: string): Promise<void> {
  const activeBoxes = await db.orm.public.PackagingOption.where({ isActive: true }).all();
  const otherActive = activeBoxes.filter((box) => box.id !== id);
  if (otherActive.length === 0) {
    throw new ConflictError(
      'Não é possível desativar a única embalagem ativa.',
      'LAST_ACTIVE_PACKAGING',
    );
  }
}

export async function updatePackagingOption(id: string, input: PackagingOptionUpdateInput) {
  const existing = await db.orm.public.PackagingOption.where({ id }).first();
  if (!existing) {
    throw new NotFoundError('Embalagem não encontrada.');
  }

  if (input.isActive === false && existing.isActive) {
    await assertCanDeactivatePackaging(id);
  }

  const updated = await db.orm.public.PackagingOption.where({ id }).update({
    ...input,
    isPlaceholder: false,
    updatedAt: new Date(),
  });

  return updated;
}
