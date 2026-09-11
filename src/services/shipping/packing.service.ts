/**
 * Pure, deterministic packing solver: decides which catalog box (or bounded
 * set of boxes) an order's items go into for a freight quote. No I/O, no
 * imports with side effects — the caller loads `PackagingOption` /
 * `PackagingOptionProduct` / `StoreConfig` and supplies plain data.
 *
 * Contract: `openspec/changes/packaging-catalog-and-packing-solver/specs/packing-solver/spec.md`.
 */

/** One unit of a product to pack — a qty-3 cart line flattens to three of these. */
export interface PackItem {
  productId: string;
  /** [length, width, height] equivalent, sorted descending. */
  dimsMmDesc: readonly [number, number, number];
  volumeMm3: number;
  weightGrams: number;
}

/** A catalog box's usable interior, as the caller loads it from `PackagingOption`. */
export interface Box {
  id: string;
  innerDimsMmDesc: readonly [number, number, number];
  innerVolumeMm3: number;
  maxWeightGrams: number;
  emptyWeightGrams: number;
}

/**
 * `PackagingOptionProduct` row, as loaded by the caller. `fits: false`
 * excludes the box for that product; `fits: true` forces the box feasible
 * for that product regardless of the longest-dimension heuristic, capped at
 * `maxQuantity` units per box *instance* (null = unbounded).
 */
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

/** A single cart line before flattening — one row per product, not per unit. */
export interface CartLine {
  productId: string;
  quantity: number;
  heightMm: number;
  widthMm: number;
  lengthMm: number;
  weightGrams: number;
}

/** Expands quantity-N cart lines into one `PackItem` per unit. Pure, no I/O. */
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

/**
 * Converts sorted-descending mm dimensions + grams into the Correios cm/kg
 * space: mm→cm rounds up, g→kg divides. `dimsMmDesc[0]` (the longest side)
 * maps to `length`, `[1]` to `width`, `[2]` (the shortest) to `height` — the
 * same convention Correios itself uses (comprimento is always the longest
 * side entered).
 */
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

/** Whether a box's own declared dimensions satisfy the Correios side/sum bounds — independent of contents. */
function boxDimsAreLegal(box: Box, correios: CorreiosConfig): boolean {
  const { lengthCm, widthCm, heightCm } = toCorreiosBounds(box.innerDimsMmDesc, 0);
  const { length, width, height } = correios.side;
  if (lengthCm < length.minCm || lengthCm > length.maxCm) return false;
  if (widthCm < width.minCm || widthCm > width.maxCm) return false;
  if (heightCm < height.minCm || heightCm > height.maxCm) return false;
  if (lengthCm + widthCm + heightCm > correios.sumMaxCm) return false;
  return true;
}

/** Declared package weight after the Correios 0.3kg floor lift, in grams. */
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

/** Whether `item`'s longest dimension clears `box` — or the override says to trust it regardless. */
function axisFits(item: PackItem, box: Box, override: PackOverride | undefined): boolean {
  if (override?.fits === false) return false;
  if (override?.fits === true) return true;
  return item.dimsMmDesc[0] <= box.innerDimsMmDesc[0];
}

/** Whether a single unit of `item`, alone, could ever go in `box` (dimension + weight, honouring overrides). */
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

/** Attempts to fit every item of `items` into a single instance of `box`. */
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

/** First-fit-decreasing: sorted by descending volume, into the first open box with room, else a fresh smallest-fitting box. */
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
      // Should not happen — per-item feasibility already confirmed some box
      // works for this product — but fail closed rather than drop the unit.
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

/**
 * Decides how `items` are boxed: the smallest single catalog box that holds
 * everything, or a bounded first-fit-decreasing split across several boxes,
 * or an explicit failure. Pure — no I/O, deterministic for identical inputs.
 */
export function solve(
  items: readonly PackItem[],
  boxes: readonly Box[],
  overrides: readonly PackOverride[],
  config: PackConfig,
): PackResult {
  if (items.length === 0) return { ok: true, packages: [] };

  // Boxes whose own declared dimensions never satisfy the Correios bounds
  // can never produce a legal package regardless of contents — drop them
  // up front so every later phase only sees usable catalog boxes.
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
