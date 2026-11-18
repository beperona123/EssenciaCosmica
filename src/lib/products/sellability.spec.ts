import { mediaCompleteness, sellabilityGaps, sellabilityMessage } from './sellability';

const media = (photo: number, gif: number, carousel: number) => [
  ...Array.from({ length: photo }, () => ({ mediaType: 'CATALOG_PHOTO' })),
  ...Array.from({ length: gif }, () => ({ mediaType: 'CATALOG_GIF' })),
  ...Array.from({ length: carousel }, () => ({ mediaType: 'CAROUSEL_PHOTO' })),
];

const FISCAL = { ncm: '33029019', cfop: '5102', originCode: 0 };

// product-media-required-to-sell C6 (owner decision 3): 1 catalog photo, 1 hover
// image (GIF or still) and at least 6 carousel photos; AD22: NCM, CFOP and origem.
describe('mediaCompleteness', () => {
  it('is complete with 1 catalog photo, 1 hover image and 6 carousel photos', () => {
    expect(mediaCompleteness(media(1, 1, 6))).toEqual({ complete: true, missing: [] });
  });

  it('names each missing piece', () => {
    expect(mediaCompleteness(media(0, 0, 4)).missing).toEqual([
      'a foto do catálogo',
      'a imagem de hover (GIF ou foto)',
      '2 fotos do carrossel',
    ]);
    expect(mediaCompleteness(media(1, 1, 5)).missing).toEqual(['1 foto do carrossel']);
  });
});

describe('sellabilityGaps / sellabilityMessage', () => {
  it('adds the missing fiscal fields (AD22)', () => {
    expect(sellabilityGaps({ media: media(1, 1, 6), ...FISCAL, ncm: null, originCode: null })).toEqual(['NCM e origem']);
  });

  it('accepts origin 0 (nacional)', () => {
    expect(sellabilityGaps({ media: media(1, 1, 6), ...FISCAL, originCode: 0 })).toEqual([]);
  });

  it('is empty for a complete product', () => {
    expect(sellabilityGaps({ media: media(1, 1, 6), ...FISCAL })).toEqual([]);
  });

  it('writes one pt-BR sentence', () => {
    expect(sellabilityMessage(['a foto do catálogo', '2 fotos do carrossel'])).toBe(
      'Para vender este produto, falta: a foto do catálogo e 2 fotos do carrossel.',
    );
    expect(sellabilityMessage(['a foto do catálogo', 'a imagem de hover (GIF ou foto)', 'NCM'])).toBe(
      'Para vender este produto, falta: a foto do catálogo, a imagem de hover (GIF ou foto) e NCM.',
    );
  });
});
