import { solve } from './packing.service';
import type { Box, PackConfig, PackItem, PackOverride } from './packing.service';
import { CORREIOS_BOUNDS } from './correiosBounds';

// A box shape whose declared dims already satisfy the Correios bounds used
// below (length 200mm/20cm >= 24cm? NO — see BOX_DIMS_OK below for the real
// "always legal" fixture). Kept small so multiple instances fit comfortably
// inside `fillFactor`.
const CORREIOS: PackConfig['correios'] = {
  minKg: 0.3,
  maxKg: 30,
  side: {
    length: { minCm: 24, maxCm: 150 },
    width: { minCm: 16, maxCm: 150 },
    height: { minCm: 4, maxCm: 150 },
  },
  sumMaxCm: 300,
};

function config(over: Partial<PackConfig> = {}): PackConfig {
  return {
    fillFactor: over.fillFactor ?? 1.3,
    maxBoxes: over.maxBoxes ?? 3,
    correios: over.correios ?? CORREIOS,
  };
}

// length=250mm(25cm) >= 24, width=180mm(18cm) >= 16, height=50mm(5cm) >= 4,
// sum = 25+18+5 = 48cm <= 300. Always Correios-legal on its own.
const BOX_DIMS_OK: [number, number, number] = [250, 180, 50];

function box(over: Partial<Box> = {}): Box {
  const dims = over.innerDimsMmDesc ?? BOX_DIMS_OK;
  return {
    id: over.id ?? 'box-1',
    innerDimsMmDesc: dims,
    innerVolumeMm3: over.innerVolumeMm3 ?? dims[0] * dims[1] * dims[2],
    maxWeightGrams: over.maxWeightGrams ?? 5000,
    emptyWeightGrams: over.emptyWeightGrams ?? 50,
  };
}

function item(over: Partial<PackItem> = {}): PackItem {
  const dims = over.dimsMmDesc ?? [80, 60, 40];
  return {
    productId: over.productId ?? 'p1',
    dimsMmDesc: dims,
    volumeMm3: over.volumeMm3 ?? dims[0] * dims[1] * dims[2],
    weightGrams: over.weightGrams ?? 200,
  };
}

describe('PackingService.solve — purity', () => {
  it('is deterministic and returns identical results for identical inputs', () => {
    const items = [item()];
    const boxes = [box()];
    const r1 = solve(items, boxes, [], config());
    const r2 = solve(items, boxes, [], config());
    expect(r1).toEqual(r2);
    expect(r1.ok).toBe(true);
  });
});

describe('PackingService.solve — single box', () => {
  it('picks the smallest active box that holds the whole order, using its inner dims', () => {
    const items = [item({ productId: 'p1', dimsMmDesc: [80, 60, 40], volumeMm3: 80 * 60 * 40, weightGrams: 200 })];
    const small = box({ id: 'small', innerDimsMmDesc: BOX_DIMS_OK });
    const large = box({
      id: 'large',
      innerDimsMmDesc: [400, 300, 200],
      innerVolumeMm3: 400 * 300 * 200,
      maxWeightGrams: 10000,
      emptyWeightGrams: 200,
    });

    // Passed out of ascending-volume order on purpose — solve must not rely
    // on caller ordering being respected blindly for the *result*, even
    // though the design says the caller pre-sorts.
    const result = solve(items, [large, small], [], config());

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages).toHaveLength(1);
    expect(result.packages[0].packagingOptionId).toBe('small');
    // BOX_DIMS_OK = [250, 180, 50] -> length, width, height
    expect(result.packages[0].lengthMm).toBe(250);
    expect(result.packages[0].widthMm).toBe(180);
    expect(result.packages[0].heightMm).toBe(50);
  });

  it('lifts an under-minimum declared weight up to the 0.3kg Correios floor', () => {
    const items = [item({ weightGrams: 50 })];
    const boxes = [box({ emptyWeightGrams: 100 })];

    const result = solve(items, boxes, [], config());

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    // 50g + 100g tare = 150g, below the 300g (0.3kg) floor.
    expect(result.packages[0].weightGrams).toBe(300);
  });
});

describe('PackingService.solve — per-item feasibility (NO_FIT)', () => {
  it('names the offending product when a unit is too large for every active box', () => {
    const items = [
      item({ productId: 'ok-item', dimsMmDesc: [80, 60, 40], volumeMm3: 80 * 60 * 40 }),
      item({ productId: 'huge-item', dimsMmDesc: [1000, 100, 100], volumeMm3: 1000 * 100 * 100 }),
    ];
    const boxes = [box()];

    const result = solve(items, boxes, [], config());

    expect(result.ok).toBe(false);
    if (result.ok || result.reason !== 'NO_FIT') throw new Error('expected NO_FIT');
    expect(result.unfit).toEqual(['huge-item']);
  });
});

describe('PackingService.solve — multi-box fallback', () => {
  function manyItems(count: number, productPrefix = 'p'): PackItem[] {
    return Array.from({ length: count }, (_, i) =>
      item({ productId: `${productPrefix}${i}`, dimsMmDesc: [80, 60, 40], volumeMm3: 80 * 60 * 40, weightGrams: 300 }),
    );
  }

  it('splits into two boxes within maxBoxes, assigning every unit exactly once', () => {
    const items = manyItems(10);
    const boxes = [box()];

    const result = solve(items, boxes, [], config({ maxBoxes: 3 }));

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages.length).toBeGreaterThan(1);
    expect(result.packages.length).toBeLessThanOrEqual(3);

    const assignedProductIds = result.packages.flatMap((p) => p.contents.map((c) => c.productId)).sort();
    expect(assignedProductIds).toEqual(items.map((i) => i.productId).sort());
  });

  it('reports EXCEEDS_MAX_BOXES when the split needs more boxes than allowed', () => {
    const items = manyItems(10);
    const boxes = [box()];

    const result = solve(items, boxes, [], config({ maxBoxes: 1 }));

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.reason).toBe('EXCEEDS_MAX_BOXES');
  });

  it('falls back to multiple boxes when the order fits no single box on weight alone', () => {
    // Two items, each individually well under any bound, but together over
    // maxWeightGrams for one box instance; volume is generous.
    const items = [
      item({ productId: 'heavy-a', dimsMmDesc: [80, 60, 40], volumeMm3: 80 * 60 * 40, weightGrams: 3000 }),
      item({ productId: 'heavy-b', dimsMmDesc: [80, 60, 40], volumeMm3: 80 * 60 * 40, weightGrams: 3000 }),
    ];
    const boxes = [box({ maxWeightGrams: 4000, emptyWeightGrams: 50 })];

    const result = solve(items, boxes, [], config({ maxBoxes: 3 }));

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages).toHaveLength(2);
  });
});

describe('PackingService.solve — Correios bounds', () => {
  it('rejects a box whose own side is outside the Correios min/max and moves on to NO_FIT with only that box in the catalog', () => {
    // Height 30mm = 3cm, below the 4cm minimum.
    const boxes = [box({ innerDimsMmDesc: [250, 180, 30], innerVolumeMm3: 250 * 180 * 30 })];
    const items = [item()];

    const result = solve(items, boxes, [], config());

    expect(result.ok).toBe(false);
    if (result.ok || result.reason !== 'NO_FIT') throw new Error('expected NO_FIT');
    expect(result.unfit).toEqual(['p1']);
  });

  it('rejects a box whose side-sum exceeds 300cm even though each side is individually within range', () => {
    // 140 + 140 + 25 = 305cm, each side within its own min/max.
    const boxes = [box({ innerDimsMmDesc: [1400, 1400, 250], innerVolumeMm3: 1400 * 1400 * 250 })];
    const items = [item()];

    const result = solve(items, boxes, [], config());

    expect(result.ok).toBe(false);
    if (result.ok || result.reason !== 'NO_FIT') throw new Error('expected NO_FIT');
  });

  it('rejects a single unit whose weight alone would exceed the 30kg Correios cap, even if the box catalog allows it', () => {
    const items = [item({ weightGrams: 31000 })];
    const boxes = [box({ maxWeightGrams: 40000, emptyWeightGrams: 100 })];

    const result = solve(items, boxes, [], config());

    expect(result.ok).toBe(false);
    if (result.ok || result.reason !== 'NO_FIT') throw new Error('expected NO_FIT');
  });
});

describe('PackingService.solve — per-product overrides', () => {
  it('excludes a box for a product with a fits:false override, using another box instead', () => {
    const items = [item({ productId: 'denied-product' })];
    const denied = box({ id: 'denied-box' });
    const fallback = box({
      id: 'fallback-box',
      innerDimsMmDesc: [400, 300, 200],
      innerVolumeMm3: 400 * 300 * 200,
      maxWeightGrams: 10000,
      emptyWeightGrams: 200,
    });
    const overrides: PackOverride[] = [
      { packagingOptionId: 'denied-box', productId: 'denied-product', fits: false, maxQuantity: null },
    ];

    const result = solve(items, [denied, fallback], overrides, config());

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages[0].packagingOptionId).toBe('fallback-box');
  });

  it('caps a fits:true override at maxQuantity per box instance, spilling the remainder into a second instance', () => {
    // Dimensions that fail the plain longest-side heuristic against the box
    // (300mm > box's 250mm longest side) — only placeable via the override.
    const items = Array.from({ length: 8 }, () =>
      item({ productId: 'capped-product', dimsMmDesc: [300, 20, 20], volumeMm3: 300 * 20 * 20, weightGrams: 50 }),
    );
    const boxes = [box({ maxWeightGrams: 5000, emptyWeightGrams: 50 })];
    const overrides: PackOverride[] = [
      { packagingOptionId: 'box-1', productId: 'capped-product', fits: true, maxQuantity: 6 },
    ];

    const result = solve(items, boxes, overrides, config({ maxBoxes: 3 }));

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages).toHaveLength(2);
    const counts = result.packages.map((p) => p.contents.length).sort((a, b) => a - b);
    expect(counts).toEqual([2, 6]);
    for (const pkg of result.packages) {
      expect(pkg.contents.length).toBeLessThanOrEqual(6);
    }
    const total = result.packages.reduce((sum, p) => sum + p.contents.length, 0);
    expect(total).toBe(8);
  });
});

describe('flattenItems', () => {
  it('flattens a quantity-N cart line into N unit PackItems, sorted-desc dims', async () => {
    const { flattenItems } = await import('./packing.service');
    const result = flattenItems([
      { productId: 'p1', quantity: 3, heightMm: 40, widthMm: 80, lengthMm: 60, weightGrams: 200 },
    ]);
    expect(result).toHaveLength(3);
    for (const unit of result) {
      expect(unit.productId).toBe('p1');
      expect(unit.dimsMmDesc).toEqual([80, 60, 40]);
      expect(unit.volumeMm3).toBe(40 * 80 * 60);
      expect(unit.weightGrams).toBe(200);
    }
  });
});

describe('toCorreiosBounds', () => {
  it('converts mm (ceiling) and grams to the Correios cm/kg space', async () => {
    const { toCorreiosBounds } = await import('./packing.service');
    const result = toCorreiosBounds([251, 180, 41], 1500);
    expect(result).toEqual({ lengthCm: 26, widthCm: 18, heightCm: 5, weightKg: 1.5 });
  });
});

// fix-carrier-min-dimensions: the real constant, not the local copy above, so a
// wrong minimum in `CORREIOS_BOUNDS` fails here.
describe('PackingService.solve — real CORREIOS_BOUNDS with the production box', () => {
  // Inner 30 × 110 × 160 mm, max 300 g, empty 80 g (production catalog, 2026-11-30).
  const prodBox = box({ id: 'prod-box', innerDimsMmDesc: [160, 110, 30], maxWeightGrams: 300, emptyWeightGrams: 80 });
  // Desejo: 87 × 15 × 15 mm, 65 g.
  const desejo = (n: number) =>
    Array.from({ length: n }, () => item({ productId: 'desejo', dimsMmDesc: [87, 15, 15], weightGrams: 65 }));
  const realConfig = () => config({ correios: CORREIOS_BOUNDS });

  it('packs one Desejo into one package in the 16 × 11 × 3 cm box', () => {
    const result = solve(desejo(1), [prodBox], [], realConfig());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages).toHaveLength(1);
    expect(result.packages[0].packagingOptionId).toBe('prod-box');
  });

  it('packs three Desejos into one package', () => {
    const result = solve(desejo(3), [prodBox], [], realConfig());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages).toHaveLength(1);
  });

  it('does not put four Desejos in one box: 80 g + 4 × 65 g exceeds the 300 g box limit', () => {
    const result = solve(desejo(4), [prodBox], [], realConfig());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.packages.length).toBeGreaterThan(1);
  });

  it('still rejects a box below the PAC/SEDEX minimum (14 × 10 × 1 cm)', () => {
    const tiny = box({ id: 'tiny', innerDimsMmDesc: [140, 100, 10], maxWeightGrams: 1000 });
    const result = solve([item({ dimsMmDesc: [50, 20, 5], weightGrams: 50 })], [tiny], [], realConfig());
    expect(result.ok).toBe(false);
  });
});
