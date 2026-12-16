// Solver puro e determinístico de empacotamento (sem I/O) que escolhe a menor caixa ou divisão multi-caixa para cotação de frete

export interface PackItem {
  productId: string;
  // Dimensões em mm ordenadas em ordem decrescente [maior, médio, menor]
  dimsMmDesc: readonly [number, number, number];
  volumeMm3: number;
  weightGrams: number;
}

export interface Box {
  id: string;
  innerDimsMmDesc: readonly [number, number, number];
  innerVolumeMm3: number;
  maxWeightGrams: number;
  emptyWeightGrams: number;
}

// fits: false exclui a caixa para o produto; fits: true ignora a heurística de maior lado até maxQuantity por caixa (null = ilimitado)
export interface PackOverride {
  packagingOptionId: string;
  productId: string;
  fits: boolean;
  maxQuantity: number | null;
}

export interface CorreiosSideBoundCm {
  minCm: number;
  maxCm: number;
}

export interface CorreiosConfig {
  minKg: number;
  maxKg: number;
  side: {
    length: CorreiosSideBoundCm;
    width: CorreiosSideBoundCm;
    height: CorreiosSideBoundCm;
  };
  sumMaxCm: number;
}

export interface PackConfig {
  fillFactor: number;
  maxBoxes: number;
  correios: CorreiosConfig;
}

export interface Package {
  packagingOptionId: string;
  weightGrams: number;
  heightMm: number;
  widthMm: number;
  lengthMm: number;
  contents: PackItem[];
}

export type PackResult =
  | { ok: true; packages: Package[] }
  | { ok: false; reason: 'NO_FIT'; unfit: string[] }
  | { ok: false; reason: 'EXCEEDS_MAX_BOXES' };

export interface CartLine {
  productId: string;
  quantity: number;
  heightMm: number;
  widthMm: number;
  lengthMm: number;
  weightGrams: number;
}

export function flattenItems(lines: readonly CartLine[]): PackItem[] {
  const items: PackItem[] = [];
  for (const line of lines) {
    const dimsMmDesc = [line.heightMm, line.widthMm, line.lengthMm].sort((a, b) => b - a) as [number, number, number];
    const volumeMm3 = line.heightMm * line.widthMm * line.lengthMm;
    for (let i = 0; i < line.quantity; i++) {
      items.push({ productId: line.productId, dimsMmDesc, volumeMm3, weightGrams: line.weightGrams });
    }
  }
  return items;
}

// Converte mm->cm arredondando para cima e g->kg; maior lado vira length (convenção dos Correios)
export function toCorreiosBounds(
  dimsMmDesc: readonly [number, number, number],
  weightGrams: number,
): { lengthCm: number; widthCm: number; heightCm: number; weightKg: number } {
  const [lengthMm, widthMm, heightMm] = dimsMmDesc;
  return {
    lengthCm: Math.ceil(lengthMm / 10),
    widthCm: Math.ceil(widthMm / 10),
    heightCm: Math.ceil(heightMm / 10),
    weightKg: weightGrams / 1000,
  };
}

function boxDimsAreLegal(box: Box, correios: CorreiosConfig): boolean {
  const { lengthCm, widthCm, heightCm } = toCorreiosBounds(box.innerDimsMmDesc, 0);
  const { length, width, height } = correios.side;
  if (lengthCm < length.minCm || lengthCm > length.maxCm) return false;
  if (widthCm < width.minCm || widthCm > width.maxCm) return false;
  if (heightCm < height.minCm || heightCm > height.maxCm) return false;
  if (lengthCm + widthCm + heightCm > correios.sumMaxCm) return false;
  return true;
}

// Aplica o piso mínimo de 0.3kg exigido pelos Correios, em gramas
function declaredWeightGrams(rawWeightGrams: number, correios: CorreiosConfig): number {
  return Math.max(rawWeightGrams, correios.minKg * 1000);
}

function findOverride(
  overrides: readonly PackOverride[],
  packagingOptionId: string,
  productId: string,
): PackOverride | undefined {
  return overrides.find((o) => o.packagingOptionId === packagingOptionId && o.productId === productId);
}

function axisFits(item: PackItem, box: Box, override: PackOverride | undefined): boolean {
  if (override?.fits === false) return false;
  if (override?.fits === true) return true;
  return item.dimsMmDesc[0] <= box.innerDimsMmDesc[0];
}

function itemFitsBoxAlone(item: PackItem, box: Box, overrides: readonly PackOverride[], correios: CorreiosConfig): boolean {
  const override = findOverride(overrides, box.id, item.productId);
  if (!axisFits(item, box, override)) return false;
  if (override?.fits === true && override.maxQuantity != null && override.maxQuantity < 1) return false;
  const maxWeight = Math.min(box.maxWeightGrams, correios.maxKg * 1000);
  return item.weightGrams + box.emptyWeightGrams <= maxWeight;
}

function toPackage(box: Box, items: PackItem[], correios: CorreiosConfig): Package {
  const rawWeight = items.reduce((sum, i) => sum + i.weightGrams, 0) + box.emptyWeightGrams;
  return {
    packagingOptionId: box.id,
    weightGrams: declaredWeightGrams(rawWeight, correios),
    lengthMm: box.innerDimsMmDesc[0],
    widthMm: box.innerDimsMmDesc[1],
    heightMm: box.innerDimsMmDesc[2],
    contents: items,
  };
}

function trySingleBox(
  items: readonly PackItem[],
  box: Box,
  overrides: readonly PackOverride[],
  config: PackConfig,
): Package | null {
  for (const item of items) {
    const override = findOverride(overrides, box.id, item.productId);
    if (!axisFits(item, box, override)) return null;
  }

  const countByProduct = new Map<string, number>();
  for (const item of items) countByProduct.set(item.productId, (countByProduct.get(item.productId) ?? 0) + 1);
  for (const [productId, count] of countByProduct) {
    const override = findOverride(overrides, box.id, productId);
    if (override?.fits === true && override.maxQuantity != null && count > override.maxQuantity) return null;
  }

  const totalVolume = items.reduce((sum, i) => sum + i.volumeMm3, 0);
  if (totalVolume > box.innerVolumeMm3 / config.fillFactor) return null;

  const rawWeight = items.reduce((sum, i) => sum + i.weightGrams, 0) + box.emptyWeightGrams;
  const maxWeight = Math.min(box.maxWeightGrams, config.correios.maxKg * 1000);
  if (rawWeight > maxWeight) return null;

  return toPackage(box, [...items], config.correios);
}

interface OpenBox {
  box: Box;
  items: PackItem[];
  volume: number;
  weight: number;
  countByProduct: Map<string, number>;
}

function tryAddToOpenBox(open: OpenBox, item: PackItem, overrides: readonly PackOverride[], config: PackConfig): boolean {
  const override = findOverride(overrides, open.box.id, item.productId);
  if (!axisFits(item, open.box, override)) return false;

  const newVolume = open.volume + item.volumeMm3;
  if (newVolume > open.box.innerVolumeMm3 / config.fillFactor) return false;

  const newWeight = open.weight + item.weightGrams;
  const maxWeight = Math.min(open.box.maxWeightGrams, config.correios.maxKg * 1000);
  if (newWeight + open.box.emptyWeightGrams > maxWeight) return false;

  if (override?.fits === true && override.maxQuantity != null) {
    const current = open.countByProduct.get(item.productId) ?? 0;
    if (current + 1 > override.maxQuantity) return false;
  }

  open.items.push(item);
  open.volume = newVolume;
  open.weight = newWeight;
  open.countByProduct.set(item.productId, (open.countByProduct.get(item.productId) ?? 0) + 1);
  return true;
}

// First-fit-decreasing por volume decrescente na primeira caixa aberta com espaço, ou abre a menor caixa compatível
function packMultiBox(
  items: readonly PackItem[],
  boxesByVolumeAsc: readonly Box[],
  overrides: readonly PackOverride[],
  config: PackConfig,
): PackResult {
  const sorted = [...items].sort((a, b) => b.volumeMm3 - a.volumeMm3);
  const open: OpenBox[] = [];

  for (const item of sorted) {
    const placed = open.some((ob) => tryAddToOpenBox(ob, item, overrides, config));
    if (placed) continue;

    const candidate = boxesByVolumeAsc.find((b) => itemFitsBoxAlone(item, b, overrides, config.correios));
    if (!candidate) {
      // Falha fechado em vez de descartar a unidade caso a pré-checagem divirja
      return { ok: false, reason: 'NO_FIT', unfit: [item.productId] };
    }

    open.push({
      box: candidate,
      items: [item],
      volume: item.volumeMm3,
      weight: item.weightGrams,
      countByProduct: new Map([[item.productId, 1]]),
    });

    if (open.length > config.maxBoxes) {
      return { ok: false, reason: 'EXCEEDS_MAX_BOXES' };
    }
  }

  return { ok: true, packages: open.map((ob) => toPackage(ob.box, ob.items, config.correios)) };
}

export function solve(
  items: readonly PackItem[],
  boxes: readonly Box[],
  overrides: readonly PackOverride[],
  config: PackConfig,
): PackResult {
  if (items.length === 0) return { ok: true, packages: [] };

  // Descarta antecipadamente caixas cujas próprias dimensões violam os limites dos Correios
  const usableBoxes = boxes
    .filter((b) => boxDimsAreLegal(b, config.correios))
    .slice()
    .sort((a, b) => a.innerVolumeMm3 - b.innerVolumeMm3);

  const unfit = new Set<string>();
  for (const item of items) {
    const hasFit = usableBoxes.some((b) => itemFitsBoxAlone(item, b, overrides, config.correios));
    if (!hasFit) unfit.add(item.productId);
  }
  if (unfit.size > 0) {
    return { ok: false, reason: 'NO_FIT', unfit: [...unfit] };
  }

  for (const box of usableBoxes) {
    const single = trySingleBox(items, box, overrides, config);
    if (single) return { ok: true, packages: [single] };
  }

  return packMultiBox(items, usableBoxes, overrides, config);
}
