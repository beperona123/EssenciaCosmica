// Regra pura de vendabilidade (mídia completa + campos fiscais de NF-e) compartilhada entre admin e servidor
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
  // 0 representa origem nacional válida
  originCode: number | null | undefined;
}

const joinPt = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;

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
