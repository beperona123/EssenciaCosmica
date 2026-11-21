import { cacheLife, cacheTag } from 'next/cache';
import { db } from '@/prisma/db';
import { ConflictError } from '@/lib/errors';
import { CACHE_TAGS } from '@/lib/cache/tags';
import { onCatalogInvalidate } from '@/lib/cache/catalogCache';
import { resolveSellableBatch, selectSellablePrice } from '@/services/orders/resolveBatch';
import { sortBrowse } from './catalogOrder';
import { unitsSoldByProduct } from './product-sales.service';
import { isUuidShaped } from '@/lib/products/slug';

const isTestEnv = process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined;
let testCachedListing: StorefrontProductListItem[] | null = null;
const testCachedProducts = new Map<string, StorefrontProductDetail>();

export function clearStorefrontProductTestCache(): void {
  testCachedListing = null;
  testCachedProducts.clear();
}

onCatalogInvalidate(() => {
  clearStorefrontProductTestCache();
});

export type SaleState = 'PRE_SALE' | 'AVAILABLE' | 'OUT_OF_STOCK';

export interface StorefrontPricing {
  basePrice: number;
  finalPrice: number;
  isDiscounted: boolean;
  discountPercentage?: number;
}

export interface AromaNote {
  name: string;
  description: string;
}

export interface StorefrontMedia {
  cardImage: string | null;
  cardHoverGif: string | null;
  galleryImages: string[];
}

export interface StorefrontProductListItem {
  id: string;
  /** Stable public URL segment: the storefront links to `/produtos/<slug>`. */
  slug: string;
  name: string;
  category: string;
  aromaNotesJson: AromaNote[];
  media: StorefrontMedia;
  saleState: SaleState;
  availableQuantity: number | null;
  pricing: StorefrontPricing | null;
}

export interface StorefrontProductDetail extends StorefrontProductListItem {
  description: string;
  volume: string;
  netWeight: string;
  ritualGuidance: string;
  ingredients: string;
  compositionInci: string;
  precautions: string;
  ritualPrePhrase: string;
  ritualPhrase: string;
  ritualComplementaryText: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toPricing(finalPrice: number, regularPrice: number): StorefrontPricing {
  const isDiscounted = finalPrice < regularPrice;
  return {
    basePrice: regularPrice,
    finalPrice,
    isDiscounted,
    ...(isDiscounted
      ? { discountPercentage: Math.round(((regularPrice - finalPrice) / regularPrice) * 100) }
      : {}),
  };
}

function mediaFor(rows: readonly { url: string; mediaType: string; displayOrder: number }[]): StorefrontMedia {
  const catalogPhoto = rows.find((r) => r.mediaType === 'CATALOG_PHOTO');
  const catalogGif = rows.find((r) => r.mediaType === 'CATALOG_GIF');
  const galleryImages = rows
    .filter((r) => r.mediaType === 'CAROUSEL_PHOTO')
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((r) => r.url);
  return {
    cardImage: catalogPhoto?.url ?? null,
    cardHoverGif: catalogGif?.url ?? null,
    galleryImages,
  };
}

/**
 * `Product.include('category')`'s relation type is weaker than a direct
 * `db.orm.public.Category` query's inferred type — narrowed here to the one
 * field the storefront reads.
 */
/** AD18: a product whose category is inactive is hidden from the storefront. */
function isInActiveCategory(product: { category: unknown }): boolean {
  return (product.category as { isActive?: boolean } | null)?.isActive !== false;
}

function categoryNameOf(product: { category: unknown }): string {
  return (product.category as { name: string }).name;
}

/** Resolves a product's live sale state, price, and available stock — `OUT_OF_STOCK` (never an error) covers both "no sellable batch" and a resolved batch that is itself `SOLD_OUT`. */
async function resolveSaleInfo(
  productId: string,
): Promise<{ saleState: SaleState; availableQuantity: number | null; pricing: StorefrontPricing | null }> {
  try {
    const batch = await resolveSellableBatch(productId);
    // A batch with no units is never shown as available, whatever its status (rows written before the order
    // transaction started closing batches at the last unit).
    if (batch.status === 'SOLD_OUT' || batch.availableQuantity <= 0) {
      return { saleState: 'OUT_OF_STOCK', availableQuantity: null, pricing: null };
    }
    const finalPrice = round2(selectSellablePrice(batch));
    return {
      saleState: batch.status === 'PRE_SALE' ? 'PRE_SALE' : 'AVAILABLE',
      availableQuantity: batch.availableQuantity,
      pricing: toPricing(finalPrice, batch.regularPrice),
    };
  } catch (err) {
    if (err instanceof ConflictError && err.code === 'OUT_OF_STOCK') {
      return { saleState: 'OUT_OF_STOCK', availableQuantity: null, pricing: null };
    }
    throw err;
  }
}

/**
 * The product list read (`GET /api/products`): identity, aroma notes, media,
 * and live sale state/price for every product. `category` is the related
 * `Category.name` — the public shape stays a plain display string
 * (product-categories design D3). A product with no sellable
 * batch is `OUT_OF_STOCK`, never an error (design D4). The list is in browse order:
 * available first, then units sold, name, id (`catalog-availability-sales-order`).
 *
 * Contract: `specs/storefront-live-data/spec.md` "Product listing reads live data".
 */
export async function listStorefrontProducts(): Promise<StorefrontProductListItem[]> {
  'use cache';
  cacheLife('storefront');
  cacheTag(CACHE_TAGS.CATALOG);

  if (isTestEnv && testCachedListing) {
    return testCachedListing;
  }

  const products = (await db.orm.public.Product.include('category').orderBy((p) => p.createdAt.desc()).all()).filter(
    isInActiveCategory,
  );
  const allMedia = await db.orm.public.ProductMedia.all();
  const mediaByProduct = new Map<string, typeof allMedia>();
  for (const m of allMedia) {
    const arr = mediaByProduct.get(m.productId) ?? [];
    arr.push(m);
    mediaByProduct.set(m.productId, arr);
  }

  const result = await Promise.all(
    products.map(async (p) => {
      const saleInfo = await resolveSaleInfo(p.id);
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        category: categoryNameOf(p),
        aromaNotesJson: (p.aromaNotesJson as AromaNote[] | null) ?? [],
        media: mediaFor(mediaByProduct.get(p.id) ?? []),
        ...saleInfo,
      };
    }),
  );

  // Browse order (`storefront-live-data`): the client receives the list already sorted and never
  // sees the sales figures that decided it.
  const ordered = sortBrowse(result, await unitsSoldByProduct());

  if (isTestEnv) {
    testCachedListing = ordered;
  }

  return ordered;
}

/**
 * The single-product read (`GET /api/products/[ref]`): same identity/price/
 * state as the list, plus every descriptive field the detail page renders.
 * Takes a slug or a legacy id. Returns `null` for an unknown reference (route maps that to a 404).
 *
 * Contract: `specs/storefront-live-data/spec.md` "Product detail reads live data".
 */
export async function getStorefrontProduct(ref: string): Promise<StorefrontProductDetail | null> {
  'use cache';
  cacheLife('storefront');
  cacheTag(CACHE_TAGS.CATALOG, `product:${ref}`);

  if (isTestEnv && testCachedProducts.has(ref)) {
    return testCachedProducts.get(ref)!;
  }

  // A reference is a slug, or a legacy product id (UUID-shaped; slugs never are).
  const p = await db.orm.public.Product.where(isUuidShaped(ref) ? { id: ref } : { slug: ref })
    .include('category')
    .first();
  if (!p || !isInActiveCategory(p)) return null;

  const media = await db.orm.public.ProductMedia.where({ productId: p.id }).all();
  const saleInfo = await resolveSaleInfo(p.id);

  const result: StorefrontProductDetail = {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: categoryNameOf(p),
    aromaNotesJson: (p.aromaNotesJson as AromaNote[] | null) ?? [],
    media: mediaFor(media),
    ...saleInfo,
    description: p.description,
    volume: p.volume,
    netWeight: p.netWeight,
    ritualGuidance: p.ritualGuidance,
    ingredients: p.ingredients,
    compositionInci: p.compositionInci,
    precautions: p.precautions,
    ritualPrePhrase: p.ritualPrePhrase,
    ritualPhrase: p.ritualPhrase,
    ritualComplementaryText: p.ritualComplementaryText,
  };

  if (isTestEnv) {
    testCachedProducts.set(ref, result);
  }

  return result;
}
