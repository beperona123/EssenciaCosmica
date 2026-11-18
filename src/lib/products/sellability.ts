/**
 * When a product may be sold (product-media-required-to-sell): complete media
 * (owner decision 3: 1 catalog photo, 1 hover image — GIF or still — and at
 * least 6 carousel photos) and the fiscal fields an NF-e needs (AD22). Pure, so
 * the admin UI and the server share one rule.
 */
export const MIN_CAROUSEL_PHOTOS = 6;

export function mediaCompleteness(media: ReadonlyArray<{ mediaType: string }>): { complete: boolean; missing: string[] } {
  const count = (type: string) => media.filter((m) => m.mediaType === type).length;
  const missing: string[] = [];
  if (count('CATALOG_PHOTO') < 1) missing.push('a foto do catálogo');
  if (count('CATALOG_GIF') < 1) missing.push('a imagem de hover (GIF ou foto)');
  const carouselShort = MIN_CAROUSEL_PHOTOS - count('CAROUSEL_PHOTO');
  if (carouselShort > 0) missing.push(carouselShort === 1 ? '1 foto do carrossel' : `${carouselShort} fotos do carrossel`);
  return { complete: missing.length === 0, missing };
}

export interface SellabilityInput {
  media: ReadonlyArray<{ mediaType: string }>;
  ncm: string | null | undefined;
  cfop: string | null | undefined;
  /** `Product.originCode`: 0 is a valid origin ("nacional"). */
  originCode: number | null | undefined;
}

const joinPt = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;

/** Everything that keeps the product off sale, as pt-BR fragments. */
export function sellabilityGaps(input: SellabilityInput): string[] {
  const gaps = mediaCompleteness(input.media).missing;
  const fiscal: string[] = [];
  if (!input.ncm?.trim()) fiscal.push('NCM');
  if (!input.cfop?.trim()) fiscal.push('CFOP');
  if (input.originCode === null || input.originCode === undefined) fiscal.push('origem');
  if (fiscal.length > 0) gaps.push(joinPt(fiscal));
  return gaps;
}

export function sellabilityMessage(gaps: string[]): string {
  return `Para vender este produto, falta: ${joinPt(gaps)}.`;
}
