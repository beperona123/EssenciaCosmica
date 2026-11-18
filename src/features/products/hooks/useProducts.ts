/** Storefront product shapes, as returned by `storefront-product.service`. Rendered server-side and passed to pages as props. */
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
  slug: string;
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
