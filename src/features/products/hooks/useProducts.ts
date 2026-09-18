import axios from 'axios';
import { apiErrorMessage } from '@/lib/http-error';

export type SaleState = 'PRE_SALE' | 'AVAILABLE' | 'OUT_OF_STOCK';

export interface AromaNote {
  name: string;
  description: string;
}

export interface StorefrontPricing {
  basePrice: number;
  finalPrice: number;
  isDiscounted: boolean;
  discountPercentage?: number;
}

export interface StorefrontMedia {
  cardImage: string | null;
  cardHoverGif: string | null;
  galleryImages: string[];
}

export interface StorefrontProduct {
  id: string;
  name: string;
  category: string;
  aromaNotesJson: AromaNote[];
  media: StorefrontMedia;
  saleState: SaleState;
  availableQuantity: number | null;
  pricing: StorefrontPricing | null;
}

export interface StorefrontProductDetail extends StorefrontProduct {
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

/**
 * Live replacement for `mockProducts.ts` — `ProductsPage`/`ProductDetailPage`
 * fetch through these instead of importing the fixture.
 *
 * Contract: `specs/storefront-live-data/spec.md`.
 */
export async function fetchStorefrontProducts(): Promise<StorefrontProduct[]> {
  try {
    const res = await axios.get('/api/products');
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao carregar produtos'));
  }
}

/** Returns `null` (not a thrown error) for an unknown id, so callers render the not-found state. */
export async function fetchStorefrontProduct(id: string): Promise<StorefrontProductDetail | null> {
  try {
    const res = await axios.get(`/api/products/${id}`);
    return res.data.data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 404) return null;
    throw new Error(apiErrorMessage(err, 'Erro ao carregar produto'));
  }
}
